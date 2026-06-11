from openpyxl import load_workbook
wb = load_workbook(r'Z:\Informe\Informes 2025\Balance Plantilla - 12 Diciembre 2025 - DEFINITIVO.xlsx', data_only=True)
ws = wb['Balance Jerarquico']
count = 0
for r in range(1, ws.max_row+1):
    rd = ws.row_dimensions[r]
    v  = ws.cell(r,1).value
    s4 = ws.cell(r,4).value
    s2 = ws.cell(r,2).value
    if v and not rd.hidden:
        prefix = '  ' * rd.outline_level
        lbl = str(v).encode('ascii','replace').decode()[:45]
        print(f'{prefix}[OL{rd.outline_level}] {lbl}  => saldo={s4}')
        count += 1
print(f'\nVisible:{count}  Total:{ws.max_row}')
