from openpyxl import load_workbook
from openpyxl.styles import Font, PatternFill, Alignment
from collections import defaultdict

FMT_NUM = '#,##0'; FMT_SALDO = '#,##0;(#,##0);"-"'
def fill_color(h): return PatternFill('solid', fgColor=h)

C_N1='1F3864'; C_N2='2E75B6'; C_N3='D6E4F0'; C_N3T='1F3864'
C_ACCT='F8FBFF'; C_ACCTT='404040'; C_GRAND='0D1B2A'

wb = load_workbook(r'Z:\Informe\Informes 2025\Balance Plantilla - 12 Diciembre 2025 - DEFINITIVO.xlsx', data_only=True)
ws_src = wb['2025-12']

accounts = []
for row in ws_src.iter_rows(min_row=11, max_row=ws_src.max_row, values_only=True):
    if not any(c is not None for c in row): continue
    if row[0] in ('Sub-Totales', None): continue
    if not row[13]: continue
    code = str(row[13]).strip()
    if not code: continue
    debe=float(row[1] or 0); haber=float(row[2] or 0); saldo=float(row[10] or 0)
    if debe==0 and haber==0: continue
    accounts.append({'debe':debe,'haber':haber,'saldo':saldo,
                     'grupo':str(row[9] or '').strip(),'nombre':str(row[11] or '').strip(),
                     'tipo':row[12],'codigo':code})

PASIVO_NC  = {'Obligaciones con Bancos L/P','Otros Prestamos','Cuentas por pagar no corrientes','Otras provisiones a L/P','Pasivos por Impuestos Diferidos'}
PATRIMONIO = {'Capital','Reservas','Utilidades acumuladas','Retiros','Resultado del ejercicio'}

def classify(acc):
    c=acc['codigo']; g=acc['grupo']; t=acc['tipo']
    p1=c.split('-')[0] if c else ''; p12='-'.join(c.split('-')[:2]) if '-' in c else ''
    if t=='Activo' or (t is None and p1=='1'):
        return 'ACTIVO','ACTIVO CORRIENTE' if p12=='1-1' else 'ACTIVO NO CORRIENTE'
    elif t=='Pasivo' or p1=='2':
        n2='PATRIMONIO' if g in PATRIMONIO else ('PASIVO NO CORRIENTE' if g in PASIVO_NC else 'PASIVO CORRIENTE')
        return 'PASIVO',n2
    elif t=='Resultado' or p1 in ('3','4'):
        return ('RESULTADO INGRESOS' if p1=='3' else 'RESULTADO GASTOS'),None
    return None,None

for acc in accounts: acc['n1'],acc['n2']=classify(acc)

N1O = ['ACTIVO','PASIVO','RESULTADO INGRESOS','RESULTADO GASTOS']
N2O = {'ACTIVO':['ACTIVO CORRIENTE','ACTIVO NO CORRIENTE'],
       'PASIVO':['PASIVO CORRIENTE','PASIVO NO CORRIENTE','PATRIMONIO'],
       'RESULTADO INGRESOS':[None],'RESULTADO GASTOS':[None]}

hier = {n1:{n2:defaultdict(list) for n2 in N2O[n1]} for n1 in N1O}
for acc in accounts:
    n1,n2=acc['n1'],acc['n2']
    if n1 in hier and n2 in hier[n1]:
        hier[n1][n2][acc['grupo']].append(acc)

# Remove and recreate sheet
SH = 'Balance Jerarquico'
if SH in wb.sheetnames: del wb[SH]
ws = wb.create_sheet(SH, 0)
ws.sheet_properties.outlinePr.summaryBelow = False
ws.sheet_properties.outlinePr.summaryRight = False
ws.sheet_view.showGridLines = False
ws.column_dimensions['A'].width = 54
ws.column_dimensions['B'].width = 21
ws.column_dimensions['C'].width = 21
ws.column_dimensions['D'].width = 21

# ── Titles ────────────────────────────────────────────────────────────────────
ws.merge_cells('A1:D1')
c=ws.cell(1,1,'MC GARCIA IMPORTACIONES Y EXPORTACIONES LIMITADA')
c.font=Font(name='Arial',bold=True,size=13,color=C_N1)
c.alignment=Alignment(horizontal='center',vertical='center')
ws.row_dimensions[1].height=24

ws.merge_cells('A2:D2')
c=ws.cell(2,1,'BALANCE TRIBUTARIO JERARQUIZADO  -  AL 31 DE DICIEMBRE 2025')
c.font=Font(name='Arial',bold=True,size=11,color=C_N2)
c.alignment=Alignment(horizontal='center',vertical='center')
ws.row_dimensions[2].height=20

ws.merge_cells('A3:D3')
c=ws.cell(3,1,'En pesos chilenos  -  Fuente: hoja 2025-12')
c.font=Font(name='Arial',size=9,color='808080')
c.alignment=Alignment(horizontal='center',vertical='center')
ws.row_dimensions[3].height=14
ws.row_dimensions[4].height=8

for ci,h in enumerate(['CUENTA / DESCRIPCION','MOV. DEBE','MOV. HABER','SALDO'],start=1):
    cell=ws.cell(5,ci,h)
    cell.font=Font(name='Arial',bold=True,size=9,color='FFFFFF')
    cell.fill=fill_color(C_GRAND)
    cell.alignment=Alignment(horizontal='right' if ci>1 else 'left',vertical='center')
ws.row_dimensions[5].height=18

r=6; gd=gh=gs=0.0

def set_num_cells(row, ci_vals, font, fill, fmt_pairs):
    """Write numeric cells B,C,D with style."""
    for ci,val,fmt in fmt_pairs:
        c2=row[ci-1]
        if val:
            c2.value=val
        c2.font=font; c2.fill=fill
        c2.alignment=Alignment(horizontal='right',vertical='center')
        c2.number_format=fmt

for n1 in N1O:
    n1d=n1h=n1s=0.0
    n1_row=r; r+=1              # N1 header placeholder written AFTER children

    for n2 in N2O[n1]:
        grupos=hier[n1][n2]
        if not any(v for v in grupos.values()): continue
        n2d=n2h=n2s=0.0
        n2_row=(r if n2 else None)
        if n2: r+=1              # N2 header placeholder

        # Outline levels:
        # With N2:    N2=OL1,  N3=OL2, Acct=OL3
        # Without N2: N3=OL1,  Acct=OL2
        ol_n3 = 2 if n2 else 1
        ol_acc = 3 if n2 else 2

        for grupo in sorted(grupos.keys()):
            accts=grupos[grupo]
            if not accts: continue
            gd2=sum(a['debe'] for a in accts)
            gh2=sum(a['haber'] for a in accts)
            gs2=sum(a['saldo'] for a in accts)
            if gd2==0 and gh2==0 and gs2==0: continue

            # ── N3 group row ─────────────────────────────────────────────────
            ws.row_dimensions[r].outline_level = ol_n3   # FIXED: was ol_n3-1
            ws.row_dimensions[r].height = 15
            f3=Font(name='Arial',bold=True,size=9,color=C_N3T); bg3=fill_color(C_N3)
            ws.cell(r,1,grupo.upper()).font=f3; ws.cell(r,1).fill=bg3
            ws.cell(r,1).alignment=Alignment(horizontal='left',vertical='center',indent=ol_n3)
            for ci,val,fmt in [(2,gd2,FMT_NUM),(3,gh2,FMT_NUM),(4,gs2,FMT_SALDO)]:
                c2=ws.cell(r,ci,val if val else None)
                c2.font=f3; c2.fill=bg3
                c2.alignment=Alignment(horizontal='right',vertical='center')
                c2.number_format=fmt
            r+=1

            # ── Account rows (hidden by default) ─────────────────────────────
            for acc in sorted(accts, key=lambda x:x['codigo']):
                ws.row_dimensions[r].outline_level = ol_acc  # FIXED: was ol_acc-1
                ws.row_dimensions[r].height=13
                ws.row_dimensions[r].hidden=True
                fa=Font(name='Arial',size=8,color=C_ACCTT)
                ws.cell(r,1,acc['codigo']+'  '+acc['nombre']).font=fa
                ws.cell(r,1).alignment=Alignment(horizontal='left',vertical='center',indent=ol_acc)
                for ci,val,fmt in [(2,acc['debe'],FMT_NUM),(3,acc['haber'],FMT_NUM),(4,acc['saldo'],FMT_SALDO)]:
                    c2=ws.cell(r,ci,val if val else None)
                    c2.font=fa
                    c2.alignment=Alignment(horizontal='right',vertical='center')
                    c2.number_format=fmt
                r+=1

            n2d+=gd2; n2h+=gh2; n2s+=gs2

        # ── N2 header (written now that we know totals) ───────────────────────
        if n2 and n2_row:
            ws.row_dimensions[n2_row].outline_level=1
            ws.row_dimensions[n2_row].height=18
            fn2=Font(name='Arial',bold=True,size=10,color='FFFFFF'); bgn2=fill_color(C_N2)
            ws.cell(n2_row,1,n2).font=fn2; ws.cell(n2_row,1).fill=bgn2
            ws.cell(n2_row,1).alignment=Alignment(horizontal='left',vertical='center',indent=1)
            for ci,val,fmt in [(2,n2d,FMT_NUM),(3,n2h,FMT_NUM),(4,n2s,FMT_SALDO)]:
                c2=ws.cell(n2_row,ci,val if val else None)
                c2.font=fn2; c2.fill=bgn2
                c2.alignment=Alignment(horizontal='right',vertical='center')
                c2.number_format=fmt

        n1d+=n2d; n1h+=n2h; n1s+=n2s

    # ── N1 header ─────────────────────────────────────────────────────────────
    ws.row_dimensions[n1_row].height=22
    ws.row_dimensions[n1_row].outline_level=0
    fn1=Font(name='Arial',bold=True,size=11,color='FFFFFF'); bgn1=fill_color(C_N1)
    ws.cell(n1_row,1,n1).font=fn1; ws.cell(n1_row,1).fill=bgn1
    ws.cell(n1_row,1).alignment=Alignment(horizontal='left',vertical='center')
    for ci,val,fmt in [(2,n1d,FMT_NUM),(3,n1h,FMT_NUM),(4,n1s,FMT_SALDO)]:
        c2=ws.cell(n1_row,ci,val if val else None)
        c2.font=fn1; c2.fill=bgn1
        c2.alignment=Alignment(horizontal='right',vertical='center')
        c2.number_format=fmt

    gd+=n1d; gh+=n1h; gs+=n1s
    ws.row_dimensions[r].height=6; r+=1   # spacer

# ── Grand total ───────────────────────────────────────────────────────────────
ws.row_dimensions[r].height=22
fgt=Font(name='Arial',bold=True,size=11,color='FFFFFF'); bggt=fill_color(C_GRAND)
ws.cell(r,1,'TOTAL GENERAL').font=fgt; ws.cell(r,1).fill=bggt
ws.cell(r,1).alignment=Alignment(horizontal='left',vertical='center')
for ci,val,fmt in [(2,gd,FMT_NUM),(3,gh,FMT_NUM),(4,gs,FMT_SALDO)]:
    c2=ws.cell(r,ci,val); c2.font=fgt; c2.fill=bggt
    c2.alignment=Alignment(horizontal='right',vertical='center')
    c2.number_format=fmt

wb.save(r'Z:\Informe\Informes 2025\Balance Plantilla - 12 Diciembre 2025 - DEFINITIVO.xlsx')
print(f'GUARDADO  filas={r}  D={gd:,.0f}  H={gh:,.0f}  S={gs:,.0f}')
