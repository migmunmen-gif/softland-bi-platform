from openpyxl import load_workbook
wb = load_workbook(r'Z:\Informe\Informes 2025\Balance Plantilla - 12 Diciembre 2025 - DEFINITIVO.xlsx', data_only=True)
print("Hojas:", wb.sheetnames[:5])
