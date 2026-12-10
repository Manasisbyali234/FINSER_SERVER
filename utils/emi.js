import { POLICY } from '../config/policy.js';

export const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export function calcEmi(principal, annualRate, months, method = 'REDUCING') {
  if (method === 'FLAT') {
    const interest = (principal * annualRate * (months / 12)) / 100;
    return round((principal + interest) / months);
  }
  const r = annualRate / 12 / 100;
  if (r === 0) return round(principal / months);
  const f = Math.pow(1 + r, months);
  return round((principal * r * f) / (f - 1));
}

const addMonths = (date, m) => {
  const d = new Date(date);
  const day = d.getDate();
  d.setMonth(d.getMonth() + m);
  if (d.getDate() < day) d.setDate(0); // clamp to month end
  return d;
};

export function buildSchedule({ principal, annualRate, months, method = 'REDUCING', startDate = new Date() }) {
  const emi = calcEmi(principal, annualRate, months, method);
  const rows = [];
  let balance = principal;
  const flatInterestPer = method === 'FLAT' ? round((principal * annualRate * (months / 12)) / 100 / months) : 0;
  const flatPrincipalPer = method === 'FLAT' ? round(principal / months) : 0;

  for (let i = 1; i <= months; i++) {
    let interest, prin, rowEmi;
    if (method === 'FLAT') {
      interest = flatInterestPer;
      prin = i === months ? round(balance) : flatPrincipalPer;
      rowEmi = round(prin + interest);
    } else {
      interest = round((balance * annualRate) / 12 / 100);
      prin = i === months ? round(balance) : round(emi - interest);
      rowEmi = round(prin + interest);
    }
    balance = round(balance - prin);
    rows.push({
      no: i,
      dueDate: addMonths(startDate, i),
      emi: rowEmi,
      principal: prin,
      interest,
      balance: Math.max(balance, 0),
      paidPrincipal: 0,
      paidInterest: 0,
      status: 'DUE',
    });
  }
  return { emi, schedule: rows };
}

export function evaluateEligibility({ customer, vehicle, loan }) {
  const reasons = [];
  const emi = calcEmi(loan.amount, loan.rate, loan.tenure, loan.method);
  const income = Number(customer?.monthlyIncome || 0);
  const obligations = Number(customer?.existingObligations || 0);
  const foir = income > 0 ? round((obligations + emi) / income) : null;

  const base = vehicle.condition === 'USED' ? Number(vehicle.valuation || 0) : Number(vehicle.onRoad || vehicle.exShowroom || 0);
  const ltv = base > 0 ? round(loan.amount / base) : null;
  const maxLtv = POLICY.maxLtv[vehicle.condition || 'NEW'];

  if (foir === null) reasons.push('Monthly income missing');
  else if (foir > POLICY.maxFoir) reasons.push(`FOIR ${foir} exceeds limit ${POLICY.maxFoir}`);
  if (ltv === null) reasons.push(vehicle.condition === 'USED' ? 'Used vehicle valuation missing' : 'Vehicle price missing');
  else if (ltv > maxLtv) reasons.push(`LTV ${ltv} exceeds limit ${maxLtv}`);
  if (loan.tenure < POLICY.minTenure || loan.tenure > POLICY.maxTenure)
    reasons.push(`Tenure must be between ${POLICY.minTenure} and ${POLICY.maxTenure} months`);

  return { emi, foir, ltv, recommendation: reasons.length ? 'REFER' : 'ELIGIBLE', reasons };
}

const DAY = 86400000;

export function dpd(loan, asOf = new Date()) {
  const overdue = loan.schedule.filter((s) => s.status !== 'PAID' && s.status !== 'WAIVED' && new Date(s.dueDate) < asOf);
  if (!overdue.length) return 0;
  return Math.floor((asOf - new Date(overdue[0].dueDate)) / DAY);
}

export const bucket = (d) => (d <= 0 ? 'CURRENT' : d <= 30 ? '1-30' : d <= 60 ? '31-60' : d <= 90 ? '61-90' : '90+');

export function overdueAmount(loan, asOf = new Date()) {
  return round(
    loan.schedule
      .filter((s) => s.status !== 'PAID' && s.status !== 'WAIVED' && new Date(s.dueDate) < asOf)
      .reduce((a, s) => a + (s.principal - s.paidPrincipal) + (s.interest - s.paidInterest), 0)
  );
}

// Simplified penal interest: rate * overdue amount * days/30 on each unpaid past-due installment, less penalty already paid.
export function penaltyDue(loan, asOf = new Date()) {
  let total = 0;
  for (const s of loan.schedule) {
    if (s.status === 'PAID' || s.status === 'WAIVED') continue;
    const days = Math.floor((asOf - new Date(s.dueDate)) / DAY);
    if (days > 0) {
      const due = s.principal - s.paidPrincipal + (s.interest - s.paidInterest);
      total += (due * POLICY.penalRateMonthly * days) / 30;
    }
  }
  return Math.max(round(total + (loan.bounceCharges || 0) - (loan.penaltyPaid || 0)), 0);
}

export function outstandingPrincipal(loan) {
  return round(
    loan.schedule
      .filter((s) => s.status !== 'WAIVED')
      .reduce((a, s) => a + (s.principal - s.paidPrincipal), 0)
  );
}

export function totalRemainingDues(loan) {
  return round(
    loan.schedule
      .filter((s) => s.status !== 'WAIVED')
      .reduce((a, s) => a + (s.principal - s.paidPrincipal) + (s.interest - s.paidInterest), 0)
  );
}

// Mutates loan: penalty first, then installments in order (interest before principal). Excess flows into future installments (advance EMI).
export function allocatePayment(loan, amount, asOf = new Date()) {
  let left = round(amount);
  const alloc = { penalty: 0, interest: 0, principal: 0 };

  const pen = penaltyDue(loan, asOf);
  const toPen = Math.min(left, pen);
  alloc.penalty = round(toPen);
  loan.penaltyPaid = round((loan.penaltyPaid || 0) + toPen);
  left = round(left - toPen);

  for (const s of loan.schedule) {
    if (left <= 0) break;
    if (s.status === 'PAID' || s.status === 'WAIVED') continue;
    const intDue = round(s.interest - s.paidInterest);
    const payInt = Math.min(left, intDue);
    s.paidInterest = round(s.paidInterest + payInt);
    left = round(left - payInt);
    alloc.interest = round(alloc.interest + payInt);

    const prinDue = round(s.principal - s.paidPrincipal);
    const payPrin = Math.min(left, prinDue);
    s.paidPrincipal = round(s.paidPrincipal + payPrin);
    left = round(left - payPrin);
    alloc.principal = round(alloc.principal + payPrin);

    const cleared = round(s.interest - s.paidInterest) <= 0 && round(s.principal - s.paidPrincipal) <= 0;
    s.status = cleared ? 'PAID' : s.paidInterest + s.paidPrincipal > 0 ? 'PARTIAL' : 'DUE';
  }

  loan.outstandingPrincipal = outstandingPrincipal(loan);
  if (loan.schedule.every((s) => s.status === 'PAID' || s.status === 'WAIVED') && penaltyDue(loan, asOf) <= 0) {
    loan.status = 'CLOSED';
    loan.closedOn = asOf;
  }
  return { allocation: alloc, unallocated: left };
}
