-- Every line of one bill (shop 10). @Invoice is the number Candela prints as "Receipt #" (sale_id, NOT invoice_no), bound by the runner: exact bill number, up to 50 characters. No dates needed.
-- Unit price and value follow the same per-unit rule as the hourly product query (pack lines are divided by pack size).
-- Voided bills are shown on purpose and flagged, so a lookup never hides a bill. Returned lines have a negative Qty.
SELECT
    sl.sale_id                                       AS InvoiceNo,
    CONVERT(varchar(16), sl.sale_date, 120)          AS SoldAt,
    u.User_name                                      AS UserName,
    p.Product_code                                   AS ProductCode,
    p.item_name                                      AS ProductName,
    sli.qty                                          AS Qty,
    (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END) AS UnitPrice,
    sli.qty * (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END) AS Value,
    ISNULL(sl.Cash_amt, 0) + ISNULL(sl.Card_amt, 0) + ISNULL(sl.CreditAmount, 0) AS BillTotal,
    CAST(ISNULL(sl.IsVoided, 0) AS int)              AS IsVoided
FROM tblSales sl WITH (NOLOCK)
INNER JOIN tblSalesLineItems sli WITH (NOLOCK) ON sli.sale_id = sl.sale_id AND sli.shop_id = sl.shop_id
INNER JOIN tblProductItem pi WITH (NOLOCK) ON sli.Product_Item_ID = pi.Product_Item_ID
INNER JOIN tblDefProducts p WITH (NOLOCK) ON pi.Product_ID = p.product_id
LEFT JOIN TblSecurityUser u WITH (NOLOCK) ON sl.user_id = u.User_id
WHERE sl.shop_id = 10
  AND sl.sale_id = @Invoice
ORDER BY p.item_name, p.Product_code;
