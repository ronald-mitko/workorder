"""
Email service — stub for development.
Replace with Microsoft Graph API calls for production.

In production, use the logged-in user's delegated token to call:
POST https://graph.microsoft.com/v1.0/me/sendMail
"""

import logging
from config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


def send_approval_request_email(wo, approver_email: str):
    """Notify approver that a work order needs review."""
    logger.info(
        f"[EMAIL STUB] Approval request for {wo.work_order_number} "
        f"sent to {approver_email}\n"
        f"  Subject: Work Order {wo.work_order_number} — Approval Needed: {wo.project_name}\n"
        f"  Client: {wo.client_name} | Stores: {wo.store_count} | Total: ${wo.total_cost}\n"
        f"  Link: {settings.app_url}/work-orders/{wo.id}"
    )


def send_approved_email(wo):
    """Notify creator that their work order was approved."""
    logger.info(
        f"[EMAIL STUB] Approval notification for {wo.work_order_number} "
        f"sent to {wo.created_by}\n"
        f"  Subject: Work Order {wo.work_order_number} — Approved: {wo.project_name}\n"
        f"  Approved by: {wo.internal_approved_by}"
    )


def send_revision_requested_email(wo, comments: str):
    """Notify creator that revisions were requested."""
    logger.info(
        f"[EMAIL STUB] Revision request for {wo.work_order_number} "
        f"sent to {wo.created_by}\n"
        f"  Subject: Revision Requested — {wo.work_order_number}: {wo.project_name}\n"
        f"  Comments: {comments}"
    )


def send_client_work_order_email(wo, pdf_bytes: bytes | None = None):
    """Send work order document to client."""
    attachment_info = f" ({len(pdf_bytes)} bytes attached)" if pdf_bytes else ""
    logger.info(
        f"[EMAIL STUB] Client work order for {wo.work_order_number} "
        f"sent to {wo.client_email}{attachment_info}\n"
        f"  Subject: Work Order {wo.work_order_number} — {wo.project_name}\n"
        f"  Client: {wo.client_name}"
    )


def send_dispatch_email(wo, team_lead_email: str, region: str, packet_bytes: bytes | None = None):
    """Send field team dispatch packet."""
    logger.info(
        f"[EMAIL STUB] Dispatch packet for {wo.work_order_number} ({region}) "
        f"sent to {team_lead_email}\n"
        f"  Subject: Field Assignment — {wo.project_name} ({region})"
    )
