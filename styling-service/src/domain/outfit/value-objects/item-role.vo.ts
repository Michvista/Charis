// Item role value object

import { ValueObject } from "../../../shared/domain/value-object.base";
import { Result } from "../../../shared/domain/result";

const VALID_ROLES = [
  "TOP",
  "BOTTOM",
  "SHOES",
  "OUTERWEAR",
  "ACCESSORY",
  "DRESS",
  "BAG",
] as const;

export type AllowedRole = (typeof VALID_ROLES)[number];

interface RoleProps {
  role: AllowedRole;
}

export class ItemRole extends ValueObject<RoleProps> {
  get value(): AllowedRole {
    return this.props.role;
  }

  public static create(role: string): Result<ItemRole> {
    const uppercaseRole = role.toUpperCase() as AllowedRole;

    if (!VALID_ROLES.includes(uppercaseRole)) {
      return Result.fail<ItemRole>(
        `Invalid item role. Allowed: ${VALID_ROLES.join(", ")}`,
      );
    }
    return Result.ok<ItemRole>(new ItemRole({ role: uppercaseRole }));
  }
}
