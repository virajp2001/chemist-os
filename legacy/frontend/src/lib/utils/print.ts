import { format } from 'date-fns';

export interface PrintSaleData {
  billNumber: string;
  customerName?: string;
  customerPhone?: string;
  items: Array<{
    medicineName: string;
    quantity: number;
    rate: number;
    total: number;
  }>;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  changeReturned: number;
  paymentMode: 'CASH' | 'UPI' | 'CARD' | 'CREDIT';
  upiReference?: string;
  createdAt: string;
  cashierName?: string;
}

/**
 * Generate HTML for thermal printer (80mm width)
 * Suitable for printing on thermal receipt printers
 */
export function generateThermalHTML(sale: PrintSaleData): string {
  const createdDate = new Date(sale.createdAt);
  const dateStr = format(createdDate, 'dd/MM/yyyy');
  const timeStr = format(createdDate, 'HH:mm');

  return `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>Receipt - ${sale.billNumber}</title>
    <style>
        * {
            margin: 0;
            padding: 0;
        }
        body {
            font-family: 'Courier New', monospace;
            width: 80mm;
            font-size: 12px;
            line-height: 1.4;
        }
        .receipt {
            width: 80mm;
            padding: 5px;
        }
        .header {
            text-align: center;
            font-weight: bold;
            border-bottom: 1px dashed #000;
            margin-bottom: 10px;
        }
        .header-title {
            font-size: 14px;
            margin-bottom: 2px;
        }
        .shop-info {
            font-size: 10px;
            line-height: 1.2;
            margin-bottom: 5px;
        }
        .bill-info {
            font-size: 11px;
            margin-bottom: 10px;
        }
        .bill-number {
            font-weight: bold;
            font-size: 12px;
        }
        .item-header {
            border-top: 1px dashed #000;
            border-bottom: 1px dashed #000;
            padding: 5px 0;
            font-weight: bold;
            display: flex;
            justify-content: space-between;
            font-size: 11px;
        }
        .item {
            padding: 3px 0;
            display: flex;
            justify-content: space-between;
            font-size: 11px;
        }
        .item-name {
            flex: 1;
        }
        .item-qty {
            width: 15px;
            text-align: center;
        }
        .item-price {
            width: 30px;
            text-align: right;
        }
        .divider {
            border-bottom: 1px dashed #000;
            margin: 8px 0;
        }
        .summary {
            font-size: 11px;
            margin: 8px 0;
        }
        .summary-row {
            display: flex;
            justify-content: space-between;
            margin: 3px 0;
        }
        .summary-row.bold {
            font-weight: bold;
            font-size: 12px;
            border-top: 1px solid #000;
            border-bottom: 1px solid #000;
            padding: 5px 0;
        }
        .payment-info {
            font-size: 10px;
            margin-top: 10px;
            text-align: center;
        }
        .footer {
            text-align: center;
            font-size: 10px;
            margin-top: 10px;
            font-style: italic;
        }
        @media print {
            body {
                width: 80mm;
            }
        }
    </style>
</head>
<body>
    <div class="receipt">
        <div class="header">
            <div class="header-title">MEDIDUKAN</div>
            <div class="shop-info">
                Medical Shop Management<br>
                Main Road, Delhi - 110001<br>
                Ph: 9876543210
            </div>
        </div>

        <div class="bill-info">
            <div class="bill-number">Bill: ${sale.billNumber}</div>
            <div style="font-size: 10px;">
                Date: ${dateStr} | Time: ${timeStr}
            </div>
            ${sale.cashierName ? `<div style="font-size: 10px;">Cashier: ${sale.cashierName}</div>` : ''}
        </div>

        <div class="divider"></div>

        <div class="item-header">
            <div>Medicine</div>
            <div style="width: 45px; text-align: right;">Qty × Rate</div>
            <div style="width: 20px; text-align: right;">Total</div>
        </div>

        ${sale.items
          .map(
            (item) => `
            <div class="item">
                <div class="item-name" style="flex: 1;">${item.medicineName}</div>
                <div style="width: 45px; text-align: right; font-size: 10px;">
                    ${item.quantity}×₹${item.rate.toFixed(0)}
                </div>
                <div style="width: 20px; text-align: right;">₹${item.total.toFixed(0)}</div>
            </div>
        `
          )
          .join('')}

        <div class="divider"></div>

        <div class="summary">
            <div class="summary-row">
                <span>Subtotal</span>
                <span>₹${sale.subtotal.toFixed(0)}</span>
            </div>
            ${
              sale.discountAmount > 0
                ? `
            <div class="summary-row">
                <span>Discount</span>
                <span>-₹${sale.discountAmount.toFixed(0)}</span>
            </div>
            `
                : ''
            }
            ${
              sale.taxAmount > 0
                ? `
            <div class="summary-row">
                <span>GST (${((sale.taxAmount / sale.subtotal) * 100).toFixed(0)}%)</span>
                <span>+₹${sale.taxAmount.toFixed(0)}</span>
            </div>
            `
                : ''
            }
            <div class="summary-row bold">
                <span>TOTAL</span>
                <span>₹${sale.totalAmount.toFixed(0)}</span>
            </div>
        </div>

        <div class="summary">
            <div class="summary-row">
                <span>Payment Mode</span>
                <span>${sale.paymentMode === 'CREDIT' ? 'Udhaar' : sale.paymentMode}</span>
            </div>
            ${
              sale.paymentMode !== 'CREDIT'
                ? `
            <div class="summary-row">
                <span>Amount Paid</span>
                <span>₹${sale.amountPaid.toFixed(0)}</span>
            </div>
            <div class="summary-row">
                <span>Change</span>
                <span>₹${sale.changeReturned.toFixed(0)}</span>
            </div>
            `
                : ''
            }
            ${
              sale.upiReference
                ? `
            <div class="summary-row" style="font-size: 10px;">
                <span>UPI Ref</span>
                <span>${sale.upiReference}</span>
            </div>
            `
                : ''
            }
        </div>

        ${
          sale.customerName
            ? `
        <div style="font-size: 10px; text-align: center; margin-top: 8px;">
            Customer: ${sale.customerName}
            ${sale.customerPhone ? `<br>Ph: ${sale.customerPhone}` : ''}
        </div>
        `
            : ''
        }

        <div class="footer">
            Thank you! Take care 💊
        </div>
    </div>

    <script>
        window.onload = function() {
            window.print();
        };
    </script>
</body>
</html>
  `;
}

/**
 * Open print preview/dialog for a sale receipt
 */
export function printReceipt(sale: PrintSaleData): void {
  const html = generateThermalHTML(sale);
  const printWindow = window.open('', '', 'width=400,height=600');
  if (printWindow) {
    printWindow.document.write(html);
    printWindow.document.close();
  }
}
