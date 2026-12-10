-- Returned items (negative quantity lines) between @From and @To. Value uses the same per-unit rule as the hourly product query.
SELECT
    CONVERT(varchar(16), sl.sale_date, 120) AS ReturnedAt,
    sl.invoice_no                           AS InvoiceNo,
    p.Product_code                          AS ProductCode,
    p.item_name                             AS ProductName,
    -sli.qty                                AS Qty,
    -sli.qty * (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END) AS Value,
    COALESCE(NULLIF(sli.ReturnReason, ''), rr.ReasonDescription) AS Reason,
    u.User_name                             AS UserName
FROM tblSales sl WITH (NOLOCK)
INNER JOIN tblSalesLineItems sli WITH (NOLOCK) ON sli.sale_id = sl.sale_id AND sli.shop_id = sl.shop_id
INNER JOIN tblProductItem pi WITH (NOLOCK) ON sli.Product_Item_ID = pi.Product_Item_ID
INNER JOIN tblDefProducts p WITH (NOLOCK) ON pi.Product_ID = p.product_id
LEFT JOIN TblDefReturnReasons rr WITH (NOLOCK) ON sli.ReasonID = rr.ReasonID
LEFT JOIN TblSecurityUser u WITH (NOLOCK) ON sl.user_id = u.User_id
WHERE sl.shop_id = 10
  AND sl.sale_date >= @From
  AND sl.sale_date < DATEADD(DAY, 1, @To)
  AND ISNULL(sl.IsVoided, 0) = 0
  AND sli.qty < 0
ORDER BY sl.sale_date, sl.invoice_no;
