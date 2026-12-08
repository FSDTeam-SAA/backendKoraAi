// Business (tenant) boundary for the legacy owner/employee APIs: a business owner's
// business is their own id; an employee belongs to the owner in businessOwnerId.
export const businessOwnerIdOf = (user) => {
  if (!user) return null;
  if (user.role === "business_owner") return String(user._id);
  if (user.role === "employee" && user.businessOwnerId) return String(user.businessOwnerId);
  return null;
};

export const isBusinessMember = (user) => ["business_owner", "employee"].includes(user?.role);

export const sameBusiness = (a, b) => {
  const ownerA = businessOwnerIdOf(a);
  return Boolean(ownerA) && ownerA === businessOwnerIdOf(b);
};

export const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
