# Allowed status changes for admins (validated by the backend).
# Closed is final. A resolved ticket can be reopened to In Progress.
ALLOWED_STATUS_TRANSITIONS: dict[str, tuple[str, ...]] = {
    "Open": ("In Progress", "Pending", "Resolved"),
    "In Progress": ("Pending", "Resolved", "Open"),
    "Pending": ("In Progress", "Resolved"),
    "Resolved": ("Closed", "In Progress"),
    "Closed": (),
}
STATUSES = ("Open", "In Progress", "Pending", "Resolved", "Closed")
ACTIVE_STATUSES = ("Open", "In Progress", "Pending")
PRIORITIES = ("Low", "Medium", "High", "Critical")
