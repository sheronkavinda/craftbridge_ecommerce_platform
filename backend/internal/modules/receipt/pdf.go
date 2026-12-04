package receipt

import (
	"bytes"
	"fmt"
	"strings"

	"codeberg.org/go-pdf/fpdf"
	"golang.org/x/text/encoding"
	"golang.org/x/text/encoding/charmap"
)

// RenderReceiptPDF renders the server-authorized receipt as an A4 PDF.
// Core fonts support Windows-1252; unsupported characters are substituted.
func (s *Service) RenderReceiptPDF(view *ReceiptView) ([]byte, error) {
	if view == nil {
		return nil, ErrInvalidReceiptInput
	}
	pdf := fpdf.New("P", "mm", "A4", "")
	pdf.SetMargins(18, 18, 18)
	pdf.SetAutoPageBreak(true, 20)
	pdf.SetTitle("CraftBridge Receipt", false)
	pdf.SetAuthor("CraftBridge", false)
	pdf.AddPage()
	text := func(value string) string {
		clean := strings.Join(strings.Fields(value), " ")
		out, _ := encoding.ReplaceUnsupported(charmap.Windows1252.NewEncoder()).String(clean)
		return out
	}
	line := func(value string, bold bool, size, height float64) {
		style := ""
		if bold {
			style = "B"
		}
		pdf.SetFont("Helvetica", style, size)
		pdf.MultiCell(0, height, text(value), "", "L", false)
	}
	rule := func() {
		pdf.SetDrawColor(220, 214, 204)
		y := pdf.GetY() + 2
		pdf.Line(18, y, 192, y)
		pdf.Ln(6)
	}
	money := func(cents int64) string { return view.Currency + " " + FormatCentsDecimal(cents) }
	mock := strings.Contains(strings.ToLower(view.PaymentMethod), "local mock") || strings.EqualFold(view.PaymentMethod, "local_mock")
	pdf.SetTextColor(182, 80, 44)
	line("CRAFTBRIDGE", true, 14, 8)
	pdf.SetTextColor(20, 33, 58)
	line("Payment receipt", true, 24, 12)
	if mock {
		pdf.SetTextColor(182, 80, 44)
		line("TEST RECEIPT - SIMULATED PAYMENT. NO MONEY CHARGED.", true, 11, 7)
		pdf.SetTextColor(20, 33, 58)
	}
	line(view.ReceiptNumber+" | "+view.Status, true, 11, 6)
	line("Order: "+view.OrderNumber+" (ID: "+view.OrderID+")", false, 10, 6)
	line("Issued: "+view.IssuedAt.UTC().Format("2006-01-02 15:04:05 UTC"), false, 10, 6)
	rule()
	line("BILLED TO", true, 10, 6)
	line(view.BuyerName, false, 11, 6)
	line(view.BuyerEmail, false, 10, 6)
	pdf.Ln(2)
	line("Payment method: "+view.PaymentMethod, false, 10, 6)
	line("Payment reference: "+view.ProviderReference, false, 10, 6)
	rule()
	if len(view.Items) > 0 {
		line("ORDER ITEMS", true, 10, 7)
		for _, item := range view.Items {
			line(item.Title, true, 11, 6)
			line(fmt.Sprintf("Qty %d | Unit: %s | Line total: %s", item.Quantity, money(item.UnitPriceCents), money(item.LineTotalCents)), false, 10, 6)
			pdf.Ln(2)
		}
		rule()
	}
	total := func(label string, cents int64, bold bool) {
		style := ""
		if bold {
			style = "B"
		}
		pdf.SetFont("Helvetica", style, 11)
		pdf.CellFormat(85, 7, text(label), "", 0, "L", false, 0, "")
		pdf.CellFormat(0, 7, text(money(cents)), "", 1, "R", false, 0, "")
	}
	// Keep the complete totals together on one page.
	if pdf.GetY() > 221 {
		pdf.AddPage()
	}
	if view.SubtotalCents != nil {
		total("Merchandise subtotal", *view.SubtotalCents, false)
	}
	if view.ShippingCents != nil {
		total("Shipping", *view.ShippingCents, false)
	}
	if view.TaxCents != nil {
		total("Tax", *view.TaxCents, false)
	}
	total("Gross paid", view.AmountCents, false)
	if view.RefundedCents > 0 {
		total("Completed refunds", -view.RefundedCents, false)
	}
	rule()
	total("Net paid", view.NetPaidCents, true)
	if mock {
		line("Local development simulation only. Not proof of an actual payment.", false, 9, 5)
	}
	var buf bytes.Buffer
	if err := pdf.Output(&buf); err != nil {
		return nil, fmt.Errorf("render receipt PDF: %w", err)
	}
	return buf.Bytes(), nil
}
