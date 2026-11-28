export const PERMISSIONS = {
  "role:read": {
    group: "Roles & Access",
    label: "View roles",
    description: "View roles and their assigned permissions.",
  },
  "role:manage": {
    group: "Roles & Access",
    label: "Manage roles",
    description: "Create, edit, and delete custom roles.",
  },
  "user:read": {
    group: "Roles & Access",
    label: "View users",
    description: "List assignable users in role assignments.",
  },
  "user_role:assign": {
    group: "Roles & Access",
    label: "Assign roles",
    description: "Assign or revoke RBAC roles for users.",
  },
  // @strip:tenant:start
  "tenant:update": {
    group: "Workspace",
    label: "Update workspace",
    description: "Update workspace name and details.",
  },
  "tenant:delete": {
    group: "Workspace",
    label: "Delete workspace",
    description: "Permanently delete the workspace.",
  },
  "member:read": {
    group: "Members",
    label: "View members",
    description: "View workspace members and pending invitations.",
  },
  "member:invite": {
    group: "Members",
    label: "Invite members",
    description: "Create and revoke workspace invitations.",
  },
  "member:remove": {
    group: "Members",
    label: "Remove members",
    description: "Remove members from the workspace.",
  },
  // @strip:tenant:end
} as const;

export type Permission = keyof typeof PERMISSIONS;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export interface PermissionMetadata {
  key: Permission;
  group: string;
  label: string;
  description: string;
}

export interface PermissionGroup {
  group: string;
  permissions: PermissionMetadata[];
}

export const PERMISSION_GROUPS: PermissionGroup[] = ALL_PERMISSIONS.reduce<
  PermissionGroup[]
>((groups, key) => {
  const meta = PERMISSIONS[key];
  const existing = groups.find((item) => item.group === meta.group);
  const entry: PermissionMetadata = {
    key,
    group: meta.group,
    label: meta.label,
    description: meta.description,
  };

  if (existing) {
    existing.permissions.push(entry);
  } else {
    groups.push({ group: meta.group, permissions: [entry] });
  }

  return groups;
}, []);

export function isValidPermission(value: string): value is Permission {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, value);
}
