// Central, configurable lending policy. Final values must be approved by the finance company.
export const ROLES = [
  'SUPER_ADMIN', 'HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER',
  'CREDIT_MANAGER', 'ACCOUNTS_EXECUTIVE', 'COLLECTION_MANAGER', 'FIELD_COLLECTOR',
  'RECOVERY_MANAGER', 'AUDITOR', 'DEALER', 'CUSTOMER',
];

export const POLICY = {
  maxFoir: 0.5,                      // (existing obligations + new EMI) / monthly income
  maxLtv: { NEW: 0.9, USED: 0.7 },   // loan amount / on-road price (new) or valuation (used)
  minTenure: 6,
  maxTenure: 60,
  penalRateMonthly: 0.02,            // 2% per month on overdue amount, pro-rated daily
  foreclosureChargeRate: 0.04,       // 4% of outstanding principal
  bounceCharge: 500,
};

// Maximum loan amount each approver role may sanction (INR)
export const AUTHORITY_LIMIT = {
  CREDIT_MANAGER: 200000,
  HEAD_OFFICE: Infinity,
  SUPER_ADMIN: Infinity,
};

export const APP_STATUS = [
  'APPLIED', 'KYC_VERIFIED', 'CREDIT_REVIEW', 'FIELD_VERIFICATION',
  'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'DISBURSED',
];
