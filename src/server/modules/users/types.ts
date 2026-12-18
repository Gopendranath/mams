import type { Paged } from "@/lib/pagination";
import type { Role } from "@/lib/roles";
import type { AuthContext } from "@/server/authorization/types";

/** User as exposed by the Admin API (LLD 02 §4.4). Never contains a hash. */
export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  baseIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  role: Role;
  baseIds: string[];
}

export interface UpdateUserInput {
  name?: string;
  role?: Role;
  isActive?: boolean;
}

export interface ReplaceBaseAccessInput {
  baseIds: string[];
}

export interface ListUsersQuery {
  page: number;
  pageSize: number;
  q?: string;
  role?: Role;
  isActive?: boolean;
  sort?: "name" | "email" | "role" | "createdAt";
  order?: "asc" | "desc";
}

export interface UserAdminService {
  listUsers(
    ctx: AuthContext,
    query: ListUsersQuery,
  ): Promise<Paged<UserSummary>>;
  createUser(ctx: AuthContext, input: CreateUserInput): Promise<UserSummary>;
  updateUser(
    ctx: AuthContext,
    userId: string,
    input: UpdateUserInput,
  ): Promise<UserSummary>;
  replaceBaseAccess(
    ctx: AuthContext,
    userId: string,
    input: ReplaceBaseAccessInput,
  ): Promise<UserSummary>;
}
