/**
 * Audit action names only — safe to import from client code.
 * Persistence lives in `lib/audit.ts` (server).
 */
export const AuditAction = {
  UserCreated: "user.created",
  UserUpdated: "user.updated",
  UserDeleted: "user.deleted",
  UsersExported: "user.exported",
  AadhaarRevealed: "user.aadhaar_revealed",
  WhatsAppShared: "user.whatsapp_shared",
  RoleChanged: "user.role_changed",
  UserSuspended: "user.suspended",
  UserReinstated: "user.reinstated",
  SuspensionNoticeSent: "user.suspension_notice",
  MemberMessageSent: "user.message_sent",

  KycSessionCreated: "kyc.session_created",
  KycStatusChanged: "kyc.status_changed",
  KycManualReview: "kyc.manual_review",
  KycWebhookRejected: "kyc.webhook_rejected",
  IdentityVerifiedByAdmin: "kyc.admin_verified",
  IdentityAdminVerificationRemoved: "kyc.admin_verification_removed",

  PanVerifyAttempted: "pan.verify_attempted",
  PanVerifySucceeded: "pan.verify_succeeded",
  PanVerifyFailed: "pan.verify_failed",

  OtpSent: "otp.sent",
  OtpVerified: "otp.verified",
  OtpFailed: "otp.failed",

  BootstrapAttempted: "admin.bootstrap_attempted",
  BootstrapSucceeded: "admin.bootstrap_succeeded",
  BootstrapRejected: "admin.bootstrap_rejected",

  RateLimited: "security.rate_limited",
  AccessDenied: "security.access_denied",

  MembershipTierCreated: "membership.tier_created",
  MembershipTierUpdated: "membership.tier_updated",
  MembershipTierDeleted: "membership.tier_deleted",
  MembershipSettingsUpdated: "membership.settings_updated",
  MembershipOrderCreated: "membership.order_created",
  MembershipPaymentCaptured: "membership.payment_captured",
  MembershipExpired: "membership.expired",
  MembershipCancelled: "membership.cancelled",
  MembershipCancelAtPeriodEnd: "membership.cancel_at_period_end",
  MembershipOfferCreated: "membership.offer_created",
  MembershipOfferUpdated: "membership.offer_updated",
  MembershipOfferDeleted: "membership.offer_deleted",
  MembershipCardIssued: "membership.card_issued",
  MembershipGranted: "membership.granted",
  RazorpayWebhookRejected: "membership.webhook_rejected",

  ContactMessageReceived: "contact.message_received",
  ContactMessageReviewed: "contact.message_reviewed",
  ContactMessageReplied: "contact.message_replied",
  ContactMessageArchived: "contact.message_archived",
  ContactMessageReopened: "contact.message_reopened",

  SupportBannerUpdated: "support.banner_updated",
  FieldProjectSaved: "project.saved",
  DonationSettingsUpdated: "donation.settings_updated",
  DonationMissionSaved: "donation.mission_saved",
  DonationCaptured: "donation.captured",
  DonationRefunded: "donation.refunded",
  DonationReceiptSent: "donation.receipt_sent",

  PaymentsSwitched: "payments.switched",
  PaymentInterestRecorded: "payments.interest_recorded",
  PaymentInterestUpdated: "payments.interest_updated",
  PaymentLinkCreated: "payments.link_created",
  PaymentLinkResent: "payments.link_resent",
  PaymentLinkPaid: "payments.link_paid",
  PaymentLinkClosed: "payments.link_closed",
} as const;

export type AuditActionValue = (typeof AuditAction)[keyof typeof AuditAction];
