"""
Document generation service.
Generates Word (.docx) and PDF documents for work orders.

Uses python-docx for Word generation.
Uses reportlab for PDF generation with interactive AcroForm fields.
"""

import io
import logging
import os
from datetime import datetime
from pathlib import Path

logger = logging.getLogger(__name__)

ASSETS_DIR = Path(__file__).resolve().parent.parent / "assets"
LOGO_PATH = ASSETS_DIR / "logo.png"

try:
    from docx import Document
    from docx.shared import Inches, Pt, RGBColor
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.enum.table import WD_TABLE_ALIGNMENT
    HAS_DOCX = True
except ImportError:
    HAS_DOCX = False
    logger.warning("python-docx not installed — Word generation disabled. pip install python-docx")

try:
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.units import inch
    from reportlab.lib.colors import HexColor, white, black
    from reportlab.pdfgen import canvas
    from reportlab.lib.utils import ImageReader
    HAS_REPORTLAB = True
except ImportError:
    HAS_REPORTLAB = False
    logger.warning("reportlab not installed — PDF generation disabled. pip install reportlab")

# Brand colors for PDF
_GREEN_DARK = HexColor("#14332D")
_GREEN_MID = HexColor("#007B4E")
_GREEN_LIGHT = HexColor("#E8F5E9")
_GREEN_BORDER = HexColor("#007B4E")
_FIELD_BG = HexColor("#FAFFFE")

# Disclaimer / terms constants (used in both Word and PDF)
_DISCLAIMERS = [
    "Once project is approved, there is 10% cancellation charge. Minimum $1,000.00",
    "Projects with less than 30 days' notice will be charged higher project rate",
    "Changes during project will be charged minimum $250.00 change fee",
]

_LATE_PAYMENT_NOTICE = (
    "Late Payments. Without prejudice to any other right or remedy available to Service Provider, "
    "if any payment has not been received by the applicable due date, Client agrees: (i) to pay a "
    "late fee of 2% of the total outstanding, undisputed amounts due, plus interest at the lesser "
    "of 1% per month or the maximum rate permitted by law, determined and compounded on a daily "
    "basis from the date originally due until the date fully paid; and (ii) Service Provider may, "
    "in its sole discretion, suspend any or all of the Services without liability until all such "
    "undisputed outstanding amounts have been paid in full and received by Service Provider. In "
    "the event Service Provider is required to commence a collection action to recover monies owed "
    "to it pursuant to this Agreement, Service Provider shall be entitled to reasonable attorneys' "
    "fees and legal expenses incurred by it in connection therewith."
)

_COVERAGE_NOTE = (
    "Advantage aims to provide 100% coverage; however locations do go uncovered due to various "
    "reasons, including but not limited to, staffing levels, schedule changes, illness, and geography."
)

_DIVISION = "922703"


def _add_header(doc, wo, include_internal: bool = True):
    """Add header section with logo to document."""
    # Add logo
    if LOGO_PATH.exists():
        logo_para = doc.add_paragraph()
        logo_para.alignment = WD_ALIGN_PARAGRAPH.LEFT
        logo_para.add_run().add_picture(str(LOGO_PATH), width=Inches(2.5))
    else:
        header_para = doc.add_paragraph()
        header_para.alignment = WD_ALIGN_PARAGRAPH.LEFT
        run = header_para.add_run("Advantage Solutions")
        run.bold = True
        run.font.size = Pt(18)
        run.font.color.rgb = RGBColor(0x14, 0x33, 0x2D)

    sub = doc.add_paragraph()
    sub.alignment = WD_ALIGN_PARAGRAPH.LEFT
    run = sub.add_run("Work Order Platform")
    run.font.size = Pt(10)
    run.font.color.rgb = RGBColor(0x00, 0x7B, 0x4E)  # Green 3

    doc.add_paragraph("")  # spacer

    # Work order info line
    info = doc.add_paragraph()
    info.add_run(f"Work Order: {wo.work_order_number}").bold = True
    info.add_run(f"    Status: {wo.status.replace('_', ' ').title()}")
    info.add_run(f"    Date: {datetime.utcnow().strftime('%B %d, %Y')}")

    # Created by, Division, Payment Terms
    details = doc.add_paragraph()
    parts = []
    if wo.created_by:
        parts.append(f"Created by: {wo.created_by}")
    parts.append(f"Division: {_DIVISION}")
    payment = getattr(wo, "payment_terms", 30) or 30
    parts.append(f"Payment Terms: Net {payment}")
    run = details.add_run("    ".join(parts))
    run.font.size = Pt(9)
    run.font.color.rgb = RGBColor(0x55, 0x55, 0x55)


def _add_client_section(doc, wo):
    """Add client info block."""
    doc.add_heading("Client Information", level=2)
    table = doc.add_table(rows=3, cols=2)
    table.style = "Light List"
    cells = table.rows[0].cells
    cells[0].text = "Client Name"
    cells[1].text = wo.client_name or ""
    cells = table.rows[1].cells
    cells[0].text = "Contact"
    cells[1].text = wo.client_contact_name or ""
    cells = table.rows[2].cells
    cells[0].text = "Email"
    cells[1].text = wo.client_email or ""


def _add_project_section(doc, wo):
    """Add project details."""
    doc.add_heading("Project Details", level=2)
    rows_data = [
        ("Project Name", wo.project_name),
        ("Project Type", wo.project_type),
        ("Description", wo.project_description or ""),
        ("Dates", f"{wo.project_start_date or 'TBD'} — {wo.project_end_date or 'TBD'}"),
    ]
    table = doc.add_table(rows=len(rows_data), cols=2)
    table.style = "Light List"
    for i, (label, value) in enumerate(rows_data):
        table.rows[i].cells[0].text = label
        table.rows[i].cells[1].text = str(value)



def _add_pricing_table(doc, wo):
    """Add combined pricing breakdown table with tier info."""
    doc.add_heading("Pricing", level=2)
    table = doc.add_table(rows=1, cols=3)
    table.style = "Light List"
    hdr = table.rows[0].cells
    hdr[0].text = "Line Item"
    hdr[1].text = "Details"
    hdr[2].text = "Amount"

    tiers = list(wo.service_level_tiers) if wo.service_level_tiers else []
    if len(tiers) > 1:
        # Per-tier base labor rows (includes cost per call, stores, visits)
        for tier in tiers:
            hours = tier.project_time_minutes / 60
            store_count = len(tier.stores) if tier.stores else 0
            cost_per_call = float(wo.hourly_rate) * hours
            tier_base = cost_per_call * store_count * tier.number_of_visits
            row = table.add_row().cells
            row[0].text = f"Base Labor — {tier.name}"
            date_str = ""
            if tier.start_date or tier.end_date:
                date_str = f" | {tier.start_date or 'TBD'} — {tier.end_date or 'TBD'}"
            row[1].text = f"${cost_per_call:,.2f}/call × {store_count} stores × {tier.number_of_visits} visit(s){date_str}"
            row[2].text = f"${tier_base:,.2f}"
    else:
        # Single-tier base labor
        row = table.add_row().cells
        row[0].text = "Base Labor"
        hours = wo.project_time_minutes / 60
        cost_per_call = float(wo.hourly_rate) * hours
        row[1].text = f"${cost_per_call:,.2f}/call × {wo.store_count} stores × {wo.number_of_visits} visit(s)"
        row[2].text = f"${float(wo.base_labor_cost):,.2f}"

    # Drive time
    if float(wo.drive_time_charges) > 0:
        row = table.add_row().cells
        row[0].text = "Drive Time"
        row[1].text = f"${float(wo.drive_time_rate):.2f} × excess visits"
        row[2].text = f"${float(wo.drive_time_charges):,.2f}"
    elif getattr(wo, "drive_time_waived", False) and float(wo.drive_time_rate or 0) > 0:
        row = table.add_row().cells
        row[0].text = "Drive Time"
        row[1].text = "WAIVED"
        row[2].text = "$0.00"

    # Admin fee
    if wo.admin_fee_enabled and float(wo.admin_fee_amount or 0) > 0:
        row = table.add_row().cells
        row[0].text = "Admin Fee"
        row[1].text = ""
        row[2].text = f"${float(wo.admin_fee_amount):,.2f}"

    # Mailing fee
    if wo.mailing_fee_enabled and float(wo.mailing_fee_amount or 0) > 0:
        row = table.add_row().cells
        row[0].text = "Mailing Fee"
        row[1].text = ""
        row[2].text = f"${float(wo.mailing_fee_amount):,.2f}"

    # Total
    row = table.add_row().cells
    row[0].text = "Total"
    row[0].paragraphs[0].runs[0].bold = True if row[0].paragraphs[0].runs else None
    row[1].text = ""
    row[2].text = f"${float(wo.total_cost):,.2f}"
    for paragraph in row[2].paragraphs:
        for run in paragraph.runs:
            run.bold = True


def _add_store_list(doc, wo):
    """Add store list table."""
    doc.add_heading(f"Store List ({wo.store_count} stores)", level=2)
    tiers = list(wo.service_level_tiers) if wo.service_level_tiers else []
    multi_tier = len(tiers) > 1
    # Build tier id->name lookup
    tier_name_map = {t.id: t.name for t in tiers} if multi_tier else {}

    if multi_tier:
        headers = ["Store #", "Name", "Service Level", "Address", "City", "State", "Zip", "Region"]
    else:
        headers = ["Store #", "Name", "Address", "City", "State", "Zip", "Region"]

    table = doc.add_table(rows=1, cols=len(headers))
    table.style = "Light List"
    for i, h in enumerate(headers):
        table.rows[0].cells[i].text = h

    for store in wo.stores:
        row = table.add_row().cells
        idx = 0
        row[idx].text = store.store_number or ""; idx += 1
        row[idx].text = store.store_name or ""; idx += 1
        if multi_tier:
            row[idx].text = tier_name_map.get(store.service_level_tier_id, "") if store.service_level_tier_id else ""
            idx += 1
        row[idx].text = store.address or ""; idx += 1
        row[idx].text = store.city or ""; idx += 1
        row[idx].text = store.state or ""; idx += 1
        row[idx].text = store.zip or ""; idx += 1
        row[idx].text = store.region or ""


def generate_internal_docx(wo) -> bytes:
    """Generate full internal work order as Word document."""
    if not HAS_DOCX:
        raise RuntimeError("python-docx is required for document generation")

    doc = Document()
    _add_header(doc, wo, include_internal=True)
    _add_client_section(doc, wo)
    _add_project_section(doc, wo)
    _add_pricing_table(doc, wo)
    _add_disclaimers(doc)
    _add_store_list(doc, wo)

    # Internal approval info
    if wo.internal_approved_by:
        doc.add_heading("Approval", level=2)
        doc.add_paragraph(f"Approved by: {wo.internal_approved_by}")
        if wo.internal_approved_at:
            doc.add_paragraph(f"Approved at: {wo.internal_approved_at}")
    if wo.internal_approval_notes:
        doc.add_paragraph(f"Notes: {wo.internal_approval_notes}")

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _add_disclaimers(doc):
    """Add terms, late payment notice, coverage note, and division to Word doc."""
    doc.add_heading("Terms & Conditions", level=2)

    for disclaimer in _DISCLAIMERS:
        p = doc.add_paragraph()
        run = p.add_run(f"Notification:  {disclaimer}")
        run.bold = True
        run.font.size = Pt(8)
        run.font.color.rgb = RGBColor(0x14, 0x33, 0x2D)

    # Late payment notice
    p = doc.add_paragraph()
    run = p.add_run(f"Notification: {_LATE_PAYMENT_NOTICE}")
    run.font.size = Pt(8)
    run.font.color.rgb = RGBColor(0x14, 0x33, 0x2D)

    # Coverage note
    p = doc.add_paragraph()
    run = p.add_run(f"Note: {_COVERAGE_NOTE}")
    run.font.size = Pt(8)
    run.font.color.rgb = RGBColor(0x88, 0x88, 0x88)
    run.italic = True

def _add_signature_lines(doc):
    """Add signature lines section."""
    doc.add_heading("Authorization", level=2)
    doc.add_paragraph("")
    doc.add_paragraph("_" * 40)
    doc.add_paragraph("Client Signature / Date")
    doc.add_paragraph("")
    doc.add_paragraph("_" * 40)
    doc.add_paragraph("Advantage Solutions / Date")


def generate_client_docx(wo) -> bytes:
    """Generate client-facing work order as Word document (no internal notes)."""
    if not HAS_DOCX:
        raise RuntimeError("python-docx is required for document generation")

    doc = Document()
    _add_header(doc, wo, include_internal=False)
    _add_client_section(doc, wo)
    _add_project_section(doc, wo)
    _add_pricing_table(doc, wo)
    _add_disclaimers(doc)
    _add_signature_lines(doc)
    _add_store_list(doc, wo)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# PDF generation helpers (reportlab)
# ---------------------------------------------------------------------------

_PDF_LEFT = 50
_PDF_RIGHT = 562  # letter width (612) - 50
_PDF_WIDTH = _PDF_RIGHT - _PDF_LEFT
_PDF_BOTTOM = 50
_PDF_TOP = 742  # letter height (792) - 50


def _pdf_new_page(c, page_height):
    """Start a new page and return the top y position."""
    c.showPage()
    return _PDF_TOP


def _pdf_draw_heading(c, text, y):
    """Draw a section heading and return new y."""
    y -= 18
    c.setFont("Helvetica-Bold", 12)
    c.setFillColor(_GREEN_DARK)
    c.drawString(_PDF_LEFT, y, text)
    y -= 3
    c.setStrokeColor(_GREEN_MID)
    c.setLineWidth(0.75)
    c.line(_PDF_LEFT, y, _PDF_RIGHT, y)
    y -= 14
    return y


def _pdf_draw_table(c, y, headers, rows, col_widths, header_bg=True, show_header=True):
    """Draw a simple table and return new y. Handles page breaks for long tables."""
    row_height = 18
    font_size = 8.5
    pad_x = 4
    pad_y = 5

    def draw_row(c, y, cells, is_header=False, is_total=False):
        x = _PDF_LEFT
        for i, (cell, w) in enumerate(zip(cells, col_widths)):
            # Background
            if is_header and header_bg:
                c.setFillColor(_GREEN_LIGHT)
                c.rect(x, y - row_height + pad_y, w, row_height, fill=1, stroke=0)
            # Border
            c.setStrokeColor(HexColor("#CCCCCC"))
            c.setLineWidth(0.5)
            c.rect(x, y - row_height + pad_y, w, row_height, fill=0, stroke=1)
            # Text
            if is_header:
                c.setFont("Helvetica-Bold", font_size)
                c.setFillColor(_GREEN_DARK)
            elif is_total:
                c.setFont("Helvetica-Bold", font_size + 0.5)
                c.setFillColor(_GREEN_DARK)
            else:
                c.setFont("Helvetica", font_size)
                c.setFillColor(black)
            text = str(cell) if cell else ""
            # Truncate if too wide
            max_chars = int(w / (font_size * 0.45))
            if len(text) > max_chars:
                text = text[: max_chars - 1] + "…"
            c.drawString(x + pad_x, y - row_height + pad_y + 5, text)
            x += w
        return y - row_height

    # Draw header row (if enabled)
    if show_header:
        if y - row_height < _PDF_BOTTOM + 40:
            y = _pdf_new_page(c, letter[1])
        y = draw_row(c, y, headers, is_header=True)

    # Draw data rows
    for row_data in rows:
        if y - row_height < _PDF_BOTTOM + 20:
            y = _pdf_new_page(c, letter[1])
            if show_header:
                y = draw_row(c, y, headers, is_header=True)
        is_total = row_data == rows[-1] and len(rows) > 1 and row_data[0] in ("Total", "TOTAL")
        y = draw_row(c, y, row_data, is_total=is_total)

    return y


def _pdf_draw_header(c, wo, y):
    """Draw logo, subtitle, and WO info. Return new y."""
    if LOGO_PATH.exists():
        try:
            img = ImageReader(str(LOGO_PATH))
            iw, ih = img.getSize()
            target_w = 2.5 * inch
            target_h = target_w * (ih / iw)
            logo_y = y + 15  # push logo up into top margin
            c.drawImage(str(LOGO_PATH), _PDF_LEFT, logo_y - target_h, width=target_w, height=target_h,
                        preserveAspectRatio=True, mask='auto')
            y -= target_h - 5
        except Exception:
            c.setFont("Helvetica-Bold", 18)
            c.setFillColor(_GREEN_DARK)
            c.drawString(_PDF_LEFT, y - 18, "Advantage Solutions")
            y -= 24
    else:
        c.setFont("Helvetica-Bold", 18)
        c.setFillColor(_GREEN_DARK)
        c.drawString(_PDF_LEFT, y - 18, "Advantage Solutions")
        y -= 24

    y -= 14

    # WO info line
    c.setFont("Helvetica-Bold", 10)
    c.setFillColor(_GREEN_DARK)
    c.drawString(_PDF_LEFT, y, f"Work Order: {wo.work_order_number}")
    c.setFont("Helvetica", 10)
    status_text = wo.status.replace("_", " ").title()
    c.drawString(_PDF_LEFT + 200, y, f"Status: {status_text}")
    c.drawString(_PDF_LEFT + 370, y, f"Date: {datetime.utcnow().strftime('%B %d, %Y')}")
    y -= 15

    # Created by + Division + Payment Terms
    c.setFont("Helvetica", 9)
    c.setFillColor(HexColor("#555555"))
    parts = []
    if wo.created_by:
        parts.append(f"Created by: {wo.created_by}")
    parts.append(f"Division: {_DIVISION}")
    payment = getattr(wo, "payment_terms", 30) or 30
    parts.append(f"Payment Terms: Net {payment}")
    c.drawString(_PDF_LEFT, y, "    ".join(parts))
    y -= 13
    return y


def _pdf_draw_client_info(c, wo, y):
    """Draw client information table."""
    y = _pdf_draw_heading(c, "Client Information", y)
    rows = [
        ("Client Name", wo.client_name or ""),
        ("Contact", wo.client_contact_name or ""),
        ("Email", wo.client_email or ""),
    ]
    col_widths = [_PDF_WIDTH * 0.3, _PDF_WIDTH * 0.7]
    y = _pdf_draw_table(c, y, [], rows, col_widths, header_bg=False, show_header=False)
    return y


def _pdf_draw_project_details(c, wo, y):
    """Draw project details table."""
    y = _pdf_draw_heading(c, "Project Details", y)
    rows = [
        ("Project Name", wo.project_name or ""),
        ("Project Type", wo.project_type or ""),
        ("Description", wo.project_description or ""),
        ("Dates", f"{wo.project_start_date or 'TBD'} — {wo.project_end_date or 'TBD'}"),
    ]
    col_widths = [_PDF_WIDTH * 0.3, _PDF_WIDTH * 0.7]
    y = _pdf_draw_table(c, y, [], rows, col_widths, header_bg=False, show_header=False)

    return y


def _pdf_draw_pricing(c, wo, y):
    """Draw combined pricing section with tier details and labor costs."""
    y = _pdf_draw_heading(c, "Pricing", y)

    tiers = list(wo.service_level_tiers) if wo.service_level_tiers else []

    if len(tiers) > 1:
        # Per-tier labor rows with cost per call, stores, visits built in
        rows = []
        for tier in tiers:
            hours = tier.project_time_minutes / 60
            store_count = len(tier.stores) if tier.stores else 0
            cost_per_call = float(wo.hourly_rate) * hours
            tier_base = cost_per_call * store_count * tier.number_of_visits
            date_str = ""
            if tier.start_date or tier.end_date:
                date_str = f" | {tier.start_date or 'TBD'} — {tier.end_date or 'TBD'}"
            rows.append((
                f"Base Labor — {tier.name}",
                f"${cost_per_call:,.2f}/call × {store_count} stores × {tier.number_of_visits} visit(s){date_str}",
                f"${tier_base:,.2f}",
            ))
    else:
        # Single tier
        hours = wo.project_time_minutes / 60
        cost_per_call = float(wo.hourly_rate) * hours
        rows = [(
            "Base Labor",
            f"${cost_per_call:,.2f}/call × {wo.store_count} stores × {wo.number_of_visits} visit(s)",
            f"${float(wo.base_labor_cost):,.2f}",
        )]

    # Drive time
    if float(wo.drive_time_charges) > 0:
        rows.append(("Drive Time", f"${float(wo.drive_time_rate):.2f} × excess visits", f"${float(wo.drive_time_charges):,.2f}"))
    elif getattr(wo, "drive_time_waived", False) and float(wo.drive_time_rate or 0) > 0:
        rows.append(("Drive Time", "WAIVED", "$0.00"))
    # Admin fee
    if wo.admin_fee_enabled and float(wo.admin_fee_amount or 0) > 0:
        rows.append(("Admin Fee", "", f"${float(wo.admin_fee_amount):,.2f}"))
    # Mailing fee
    if wo.mailing_fee_enabled and float(wo.mailing_fee_amount or 0) > 0:
        rows.append(("Mailing Fee", "", f"${float(wo.mailing_fee_amount):,.2f}"))
    rows.append(("Total", "", f"${float(wo.total_cost):,.2f}"))

    col_widths = [_PDF_WIDTH * 0.22, _PDF_WIDTH * 0.53, _PDF_WIDTH * 0.25]
    y = _pdf_draw_table(c, y, ["Line Item", "Details", "Amount"], rows, col_widths)
    return y


def _pdf_draw_disclaimers(c, wo, y):
    """Draw disclaimers, late payment notice, coverage note, and division."""
    y = _pdf_draw_heading(c, "Terms & Conditions", y)

    font_size = 7.5
    line_height = 10
    pad = 8
    box_left = _PDF_LEFT
    box_width = _PDF_WIDTH

    # --- Notification boxes ---
    c.setFont("Helvetica-Bold", font_size)
    for disclaimer in _DISCLAIMERS:
        text = f"Notification:  {disclaimer}"
        # Estimate height
        box_h = line_height + pad * 2
        if y - box_h < _PDF_BOTTOM + 40:
            y = _pdf_new_page(c, letter[1])
            y = _pdf_draw_heading(c, "Terms & Conditions", y)
        # Background
        c.setFillColor(HexColor("#C8F7E8"))
        c.rect(box_left, y - box_h, box_width, box_h, fill=1, stroke=0)
        # Border
        c.setStrokeColor(HexColor("#00B377"))
        c.setLineWidth(0.5)
        c.rect(box_left, y - box_h, box_width, box_h, fill=0, stroke=1)
        # Text
        c.setFillColor(_GREEN_DARK)
        c.setFont("Helvetica-Bold", font_size)
        c.drawString(box_left + pad, y - box_h + pad, text)
        y -= box_h + 2

    y -= 4

    # --- Late payment notice (multi-line wrapped) ---
    from reportlab.lib.utils import simpleSplit
    text = f"Notification: {_LATE_PAYMENT_NOTICE}"
    lines = simpleSplit(text, "Helvetica", font_size, box_width - pad * 2)
    box_h = len(lines) * line_height + pad * 2

    if y - box_h < _PDF_BOTTOM + 40:
        y = _pdf_new_page(c, letter[1])

    c.setFillColor(HexColor("#C8F7E8"))
    c.rect(box_left, y - box_h, box_width, box_h, fill=1, stroke=0)
    c.setStrokeColor(HexColor("#00B377"))
    c.setLineWidth(0.5)
    c.rect(box_left, y - box_h, box_width, box_h, fill=0, stroke=1)
    c.setFillColor(_GREEN_DARK)
    c.setFont("Helvetica", font_size)
    text_y = y - pad - line_height + 2
    for line in lines:
        c.drawString(box_left + pad, text_y, line)
        text_y -= line_height
    y -= box_h + 6

    # --- Coverage note ---
    lines = simpleSplit(f"Note: {_COVERAGE_NOTE}", "Helvetica", font_size, box_width - pad * 2)
    block_h = len(lines) * line_height + 4
    if y - block_h < _PDF_BOTTOM + 40:
        y = _pdf_new_page(c, letter[1])
    c.setFillColor(HexColor("#888888"))
    c.setFont("Helvetica", font_size)
    for line in lines:
        c.drawString(box_left, y, line)
        y -= line_height
    y -= 8

    return y


def _pdf_draw_authorization(c, wo, y):
    """Draw authorization section with interactive AcroForm signature/date fields."""
    y = _pdf_draw_heading(c, "Authorization", y)

    # Check if we need a new page for the full signature block (~120pt)
    if y - 140 < _PDF_BOTTOM:
        y = _pdf_new_page(c, letter[1])
        y = _pdf_draw_heading(c, "Authorization", y)

    c.setFont("Helvetica", 8.5)
    c.setFillColor(_GREEN_DARK)
    c.drawString(_PDF_LEFT, y,
                 "By signing below, both parties agree to the terms and pricing outlined in this work order.")
    c.setFont("Helvetica", 7)
    c.setFillColor(HexColor("#666666"))
    c.drawString(_PDF_LEFT, y - 11,
                 "Please open this PDF in Adobe Acrobat Reader to fill in the signature fields.")
    y -= 30

    field_w_sig = _PDF_WIDTH * 0.55
    field_w_date = _PDF_WIDTH * 0.25
    gap = 20
    field_h = 24

    # --- Client Signature ---
    c.setFont("Helvetica", 8)
    c.setFillColor(_GREEN_DARK)
    c.drawString(_PDF_LEFT, y, "Client Signature")
    c.drawString(_PDF_LEFT + field_w_sig + gap, y, "Date")
    y -= field_h + 4

    c.acroForm.textfield(
        name="client_signature", tooltip="Client Signature",
        x=_PDF_LEFT, y=y, width=field_w_sig, height=field_h,
        borderWidth=1, borderColor=_GREEN_BORDER, fillColor=_FIELD_BG,
        textColor=_GREEN_DARK, fontName="Helvetica", fontSize=11,
    )
    c.acroForm.textfield(
        name="client_date", tooltip="Date",
        x=_PDF_LEFT + field_w_sig + gap, y=y, width=field_w_date, height=field_h,
        borderWidth=1, borderColor=_GREEN_BORDER, fillColor=_FIELD_BG,
        textColor=_GREEN_DARK, fontName="Helvetica", fontSize=11,
    )
    y -= 28

    # --- Advantage Solutions Signature ---
    c.setFont("Helvetica", 8)
    c.setFillColor(_GREEN_DARK)
    c.drawString(_PDF_LEFT, y, "Advantage Solutions")
    c.drawString(_PDF_LEFT + field_w_sig + gap, y, "Date")
    y -= field_h + 4

    c.acroForm.textfield(
        name="advsol_signature", tooltip="Advantage Solutions Signature",
        x=_PDF_LEFT, y=y, width=field_w_sig, height=field_h,
        borderWidth=1, borderColor=_GREEN_BORDER, fillColor=_FIELD_BG,
        textColor=_GREEN_DARK, fontName="Helvetica", fontSize=11,
    )
    c.acroForm.textfield(
        name="advsol_date", tooltip="Date",
        x=_PDF_LEFT + field_w_sig + gap, y=y, width=field_w_date, height=field_h,
        borderWidth=1, borderColor=_GREEN_BORDER, fillColor=_FIELD_BG,
        textColor=_GREEN_DARK, fontName="Helvetica", fontSize=11,
    )
    y -= 20
    return y


def _pdf_draw_store_list(c, wo, y):
    """Draw store list table with page break support."""
    y = _pdf_draw_heading(c, f"Store List ({wo.store_count} stores)", y)
    tiers = list(wo.service_level_tiers) if wo.service_level_tiers else []
    multi_tier = len(tiers) > 1
    tier_name_map = {t.id: t.name for t in tiers} if multi_tier else {}

    if multi_tier:
        headers = ["Store #", "Name", "Svc Level", "Address", "City", "State", "Zip", "Region"]
        col_widths = [45, 75, 60, 100, 60, 35, 40, 97]
    else:
        headers = ["Store #", "Name", "Address", "City", "State", "Zip", "Region"]
        col_widths = [50, 90, 115, 68, 38, 42, 109]

    rows = []
    for s in wo.stores:
        if multi_tier:
            tier_name = tier_name_map.get(s.service_level_tier_id, "") if s.service_level_tier_id else ""
            rows.append([
                s.store_number or "", s.store_name or "", tier_name,
                s.address or "", s.city or "", s.state or "", s.zip or "", s.region or "",
            ])
        else:
            rows.append([
                s.store_number or "", s.store_name or "", s.address or "",
                s.city or "", s.state or "", s.zip or "", s.region or "",
            ])
    y = _pdf_draw_table(c, y, headers, rows, col_widths)
    return y


def generate_client_pdf(wo) -> bytes | None:
    """Generate client-facing PDF with interactive signature fields."""
    if not HAS_REPORTLAB:
        logger.warning("reportlab not available — falling back to Word doc bytes")
        try:
            return generate_client_docx(wo)
        except RuntimeError:
            logger.warning("Document generation unavailable — skipping attachment")
            return None

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    c.setAuthor("Advantage Solutions")
    c.setTitle(f"Work Order {wo.work_order_number}")
    c.setSubject(f"Client Work Order - {wo.project_name}")

    y = _PDF_TOP
    y = _pdf_draw_header(c, wo, y)
    y = _pdf_draw_client_info(c, wo, y)
    y = _pdf_draw_project_details(c, wo, y)
    y = _pdf_draw_pricing(c, wo, y)
    y = _pdf_draw_disclaimers(c, wo, y)
    y = _pdf_draw_authorization(c, wo, y)

    c.save()
    return buf.getvalue()
