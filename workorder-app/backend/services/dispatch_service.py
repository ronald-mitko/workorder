"""
Dispatch service — splits stores by region/district and generates Excel field packets.
"""

import io
from collections import defaultdict
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side


# Brand colors
GREEN_4 = "14332D"
GREEN_2 = "00C48D"
CREAM = "FFF3E3"


def split_stores_by_region(stores: list) -> dict[str, list]:
    """Group stores by their region field."""
    groups: dict[str, list] = defaultdict(list)
    for store in stores:
        key = store.region or "Unassigned"
        groups[key].append(store)
    return dict(sorted(groups.items()))


def generate_field_packet(wo, region: str, stores: list) -> bytes:
    """
    Generate an Excel field packet for a specific region/team.

    Contains:
    - Project overview header
    - Store list with addresses
    - Blank columns for completion tracking
    - Summary row
    """
    wb = Workbook()
    ws = wb.active
    ws.title = region[:31]  # Excel sheet name limit

    # Styles
    header_font = Font(name="Arial", size=14, bold=True, color=CREAM)
    header_fill = PatternFill(start_color=GREEN_4, end_color=GREEN_4, fill_type="solid")
    sub_font = Font(name="Arial", size=10, color=GREEN_2)
    col_header_font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
    col_header_fill = PatternFill(start_color=GREEN_2, end_color=GREEN_2, fill_type="solid")
    thin_border = Border(
        left=Side(style="thin"),
        right=Side(style="thin"),
        top=Side(style="thin"),
        bottom=Side(style="thin"),
    )

    # Column widths
    ws.column_dimensions["A"].width = 12
    ws.column_dimensions["B"].width = 25
    ws.column_dimensions["C"].width = 30
    ws.column_dimensions["D"].width = 15
    ws.column_dimensions["E"].width = 8
    ws.column_dimensions["F"].width = 10
    ws.column_dimensions["G"].width = 15
    ws.column_dimensions["H"].width = 15
    ws.column_dimensions["I"].width = 25

    # Header section
    ws.merge_cells("A1:I1")
    cell = ws["A1"]
    cell.value = "Advantage Solutions — Field Assignment"
    cell.font = header_font
    cell.fill = header_fill
    cell.alignment = Alignment(horizontal="left", vertical="center")
    ws.row_dimensions[1].height = 35

    # Project info rows
    info_rows = [
        ("Project:", wo.project_name),
        ("Type:", wo.project_type),
        ("Region:", region),
        ("Dates:", f"{wo.project_start_date or 'TBD'} — {wo.project_end_date or 'TBD'}"),
        ("Visits:", str(wo.number_of_visits)),
        ("Time per Store:", f"{wo.project_time_minutes} min ({wo.project_time_minutes / 60:.1f} hrs)"),
        ("Stores in Packet:", str(len(stores))),
    ]

    row = 3
    for label, value in info_rows:
        ws.cell(row=row, column=1, value=label).font = Font(name="Arial", size=10, bold=True)
        ws.cell(row=row, column=2, value=value).font = sub_font
        row += 1

    # Description
    if wo.project_description:
        row += 1
        ws.cell(row=row, column=1, value="Description:").font = Font(name="Arial", size=10, bold=True)
        ws.merge_cells(start_row=row, start_column=2, end_row=row, end_column=9)
        ws.cell(row=row, column=2, value=wo.project_description).font = Font(name="Arial", size=10)
        row += 1

    # Store list header
    row += 1
    columns = ["Store #", "Store Name", "Address", "City", "State", "Zip", "Completed", "Initials", "Notes"]
    for col_idx, col_name in enumerate(columns, 1):
        cell = ws.cell(row=row, column=col_idx, value=col_name)
        cell.font = col_header_font
        cell.fill = col_header_fill
        cell.alignment = Alignment(horizontal="center")
        cell.border = thin_border

    # Store data rows
    data_start = row + 1
    for store in stores:
        row += 1
        values = [
            store.store_number or "",
            store.store_name or "",
            store.address or "",
            store.city or "",
            store.state or "",
            store.zip or "",
            "",  # Completed (blank for field team)
            "",  # Initials (blank)
            "",  # Notes (blank)
        ]
        for col_idx, val in enumerate(values, 1):
            cell = ws.cell(row=row, column=col_idx, value=val)
            cell.font = Font(name="Arial", size=10)
            cell.border = thin_border

    # Summary row
    row += 1
    ws.cell(row=row, column=1, value="TOTAL STORES:").font = Font(name="Arial", size=10, bold=True)
    ws.cell(row=row, column=2, value=len(stores)).font = Font(name="Arial", size=10, bold=True)

    # Freeze panes (below header row of store table)
    ws.freeze_panes = f"A{data_start}"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def generate_all_packets(wo) -> dict[str, bytes]:
    """
    Generate Excel packets for all regions in a work order.
    Returns a dict mapping region name to Excel bytes.
    """
    groups = split_stores_by_region(wo.stores)
    packets = {}
    for region, stores in groups.items():
        packets[region] = generate_field_packet(wo, region, stores)
    return packets
