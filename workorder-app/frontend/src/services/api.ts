import axios from 'axios';
import type { Store, WorkOrder, WorkOrderDetail, WorkOrderCreatePayload } from '../types';

const api = axios.create({
  baseURL: '',
  withCredentials: true,
});

// Auth
export const getMe = () => api.get('/auth/me').then(r => r.data);

// Stores
export const getStores = (params?: {
  region?: string;
  state?: string;
  district?: string;
  master_chain?: string;
  chain?: string;
  search?: string;
}) => api.get<Store[]>('/api/stores', { params }).then(r => r.data);

export const getRegions = () =>
  api.get<string[]>('/api/stores/regions').then(r => r.data);

export const getDistricts = (region?: string) =>
  api.get<string[]>('/api/stores/districts', { params: { region } }).then(r => r.data);

export const getMasterChains = () =>
  api.get<string[]>('/api/stores/master-chains').then(r => r.data);

export const getChains = (master_chain?: string) =>
  api.get<string[]>('/api/stores/chains', { params: { master_chain } }).then(r => r.data);

export const getStates = (master_chain?: string, chain?: string) =>
  api.get<string[]>('/api/stores/states', { params: { master_chain, chain } }).then(r => r.data);

// Work Orders
export const getWorkOrders = (params?: { status?: string; client?: string }) =>
  api.get<WorkOrder[]>('/api/work-orders', { params }).then(r => r.data);

export const getWorkOrder = (id: number) =>
  api.get<WorkOrderDetail>(`/api/work-orders/${id}`).then(r => r.data);

export const createWorkOrder = (data: WorkOrderCreatePayload) =>
  api.post<WorkOrderDetail>('/api/work-orders', data).then(r => r.data);

export const updateWorkOrder = (id: number, data: WorkOrderCreatePayload) =>
  api.put<WorkOrderDetail>(`/api/work-orders/${id}`, data).then(r => r.data);

export const deleteWorkOrder = (id: number) =>
  api.delete(`/api/work-orders/${id}`).then(r => r.data);

// Workflow Actions
export const getApprovers = () =>
  api.get<string[]>('/api/work-orders/config/approvers').then(r => r.data);

export const submitForApproval = (id: number) =>
  api.post<WorkOrderDetail>(`/api/work-orders/${id}/submit-for-approval`, {}).then(r => r.data);

export const approveWorkOrder = (id: number) =>
  api.post<WorkOrderDetail>(`/api/work-orders/${id}/approve`).then(r => r.data);

export const requestRevision = (id: number, comment: string) =>
  api.post<WorkOrderDetail>(`/api/work-orders/${id}/request-revision`, { comment }).then(r => r.data);

export const sendToClient = (id: number) =>
  api.post<WorkOrderDetail>(`/api/work-orders/${id}/send-to-client`).then(r => r.data);

export const markClientApproved = (id: number) =>
  api.post<WorkOrderDetail>(`/api/work-orders/${id}/client-approved`).then(r => r.data);

export const markClientRevision = (id: number, comment: string) =>
  api.post<WorkOrderDetail>(`/api/work-orders/${id}/client-revision`, { comment }).then(r => r.data);

// Comments
export interface Comment {
  id: number;
  work_order_id: number;
  author: string;
  comment: string;
  comment_type: string;
  created_at: string;
}

export const getComments = (workOrderId: number) =>
  api.get<Comment[]>(`/api/work-orders/${workOrderId}/comments`).then(r => r.data);

export const addComment = (workOrderId: number, comment: string) =>
  api.post<Comment>(`/api/work-orders/${workOrderId}/comments`, { comment, comment_type: 'general' }).then(r => r.data);

// Dispatch
export interface DispatchRegionPreview {
  store_count: number;
  stores: { store_number: string; store_name: string; city: string; state: string }[];
}

export const getDispatchPreview = (workOrderId: number) =>
  api.get<Record<string, DispatchRegionPreview>>(`/api/work-orders/${workOrderId}/dispatch-preview`).then(r => r.data);

export const dispatchWorkOrder = (workOrderId: number) =>
  api.post<WorkOrderDetail>(`/api/work-orders/${workOrderId}/dispatch`).then(r => r.data);

export const getDispatchDownloadUrl = (workOrderId: number, region: string) =>
  `/api/work-orders/${workOrderId}/dispatch-download?region=${encodeURIComponent(region)}`;

// Document Downloads
export const getDownloadUrl = (workOrderId: number, version: 'internal' | 'client' = 'internal') =>
  `/api/work-orders/${workOrderId}/download?version=${version}`;

export const getStoreListCsvUrl = (workOrderId: number) =>
  `/api/work-orders/${workOrderId}/store-list-csv`;

// Reference Data (Warehouse)
export interface RefClient {
  ClientID: string;
  ClientName: string;
}

export interface RefPeriod {
  Period: number;
  StartOfCycle: string;
  EndOfCycle: string;
  CycleNumber: number;
  YearOfCycle: number;
}

export const getRefClients = () =>
  api.get<RefClient[]>('/api/work-orders/config/clients').then(r => r.data);

export const getRefPeriods = () =>
  api.get<RefPeriod[]>('/api/work-orders/config/periods').then(r => r.data);

// Publish to Warehouse
export interface PublishRequest {
  team: string;
  revenue_type: string;
  coverage_type: string;
  master_client_id: string;
}

export const publishToWarehouse = (workOrderId: number, data: PublishRequest) =>
  api.post<{ message: string; rows_inserted: number }>(`/api/work-orders/${workOrderId}/publish-to-warehouse`, data).then(r => r.data);
