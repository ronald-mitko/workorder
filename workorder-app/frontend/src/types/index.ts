export interface UserInfo {
  email: string;
  name: string;
  roles: string[];
}

export interface Store {
  store_id: string;
  store_name: string;
  store_number: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  region: string;
  district: string;
  chain_id?: string;
  store_priority: number;
  store_frequency?: number;
  master_chain?: string;
  chain?: string;
}

export interface ServiceLevelTier {
  id?: number;
  name: string;
  number_of_visits: number;
  cadence?: string;
  project_time_minutes: number;
  sort_order?: number;
  store_count?: number;
  store_ids?: string[];
}

export interface WorkOrder {
  id: number;
  work_order_number: string;
  client_name: string;
  client_email?: string;
  client_contact_name?: string;
  project_name: string;
  project_type: string;
  project_description?: string;
  project_time_minutes: number;
  number_of_visits: number;
  store_count: number;
  rate_name?: string;
  hourly_rate: number;
  drive_time_enabled: boolean;
  drive_time_rate: number;
  drive_time_scope: string;
  base_labor_cost: number;
  drive_time_charges: number;
  total_cost: number;
  project_start_date?: string;
  project_end_date?: string;
  status: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface WorkOrderDetail extends WorkOrder {
  client_email?: string;
  client_contact_name?: string;
  project_description?: string;
  internal_approver_email?: string;
  internal_approved_by?: string;
  internal_approved_at?: string;
  internal_approval_notes?: string;
  client_approved_at?: string;
  client_approval_notes?: string;
  stores: StoreAssignment[];
  service_level_tiers: ServiceLevelTier[];
}

export interface StoreAssignment extends Store {
  id: number;
  service_level_tier_id?: number;
  service_level_tier_name?: string;
}

export interface ServiceLevelTierPayload {
  name: string;
  number_of_visits: number;
  cadence: string;
  project_time_minutes: number;
  store_ids: string[];
}

export interface WorkOrderCreatePayload {
  client_name: string;
  client_email?: string;
  client_contact_name?: string;
  project_name: string;
  project_type: string;
  project_description?: string;
  project_time_minutes: number;
  number_of_visits: number;
  project_start_date?: string;
  project_end_date?: string;
  rate_name: string;
  hourly_rate: number;
  drive_time_enabled: boolean;
  drive_time_rate: number;
  drive_time_scope: string;
  stores: Store[];
  service_level_tiers?: ServiceLevelTierPayload[];
}

export type WorkOrderStatus =
  | 'draft'
  | 'pending_internal_approval'
  | 'internally_approved'
  | 'revision_requested'
  | 'pending_client_approval'
  | 'client_approved'
  | 'client_revision_requested'
  | 'dispatched';
