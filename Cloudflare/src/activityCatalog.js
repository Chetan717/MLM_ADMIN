// Only these fixed labels may enter the feed. Never send form bodies or URLs.
export const pages = {
  dashboard: "Home", companies: "Companies", templates: "Templates", graphics: "App Graphics",
  marketing: "Marketing", removebg: "Remove Background API", userdashboard: "Subscriptions",
  leads: "User Leads", templatedata: "Template Data", adminmanagement: "Admin Management",
  security: "Login Activity", taskmanagement: "Task Management", notifications: "Notifications",
  "delete-requests": "Delete Requests", expense: "Expense Manager", popups: "App Popups",
  "video-editing": "Video Editing", plans: "App Plans", payments: "Payments",
  session: "Admin session", activity: "Activity Log",
};

export const events = {
  login: "Signed in", unlock: "Unlocked session", logout: "Requested sign-out",
  view: "Opened page", edit: "Opened edit form", add: "Opened create form", copy: "Opened copy form",
  create: "Created record", update: "Updated record", remove: "Deleted record",
  enable: "Enabled record", disable: "Disabled record", save: "Saved changes",
  qc: "Saved quality check", access: "Updated template access", duplicate: "Copied template",
  catalog: "Rebuilt template catalog", request: "Requested deletion", approve: "Approved deletion",
  reject: "Rejected deletion", assign: "Assigned leads", leadDelete: "Processed account deletions",
  export: "Exported data", upload: "Uploaded media", blocked: "Blocked preview interaction",
  taskStatus: "Changed task status", fileUpload: "Uploaded attachment", fileDelete: "Removed attachment",
  fileDownload: "Requested attachment download", fileView: "Opened attachment",
  member: "Saved marketing member", memberDelete: "Deleted marketing member",
  coupon: "Saved coupon", couponDelete: "Deleted coupon", password: "Updated credentials",
  revoke: "Revoked session", publish: "Published settings", send: "Submitted notification",
  repair: "Repaired video credits", reconcile: "Checked payment status", close: "Closed payment order",
  cleanup: "Processed payment cleanup", video: "Updated video request", videoRead: "Viewed video request",
  videoAdmin: "Updated video panel", videoFiles: "Requested video files", music: "Saved music",
  musicDelete: "Removed music", profile: "Saved profile", profileDelete: "Removed profile",
  membersTab: "Opened members", couponsTab: "Opened coupons", select: "Opened section", saveLead: "Saved lead",
};
