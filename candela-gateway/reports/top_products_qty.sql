-- Best selling products by quantity between @From and @To (both days included), shop 10, voided bills left out.
-- @Top is bound by the runner (a whole number, 1 to 100). Quantity and value are net of returns, like the hourly product query.
SELECT TOP (@Top)
    p.Product_code                                   AS ProductCode,
    p.item_name                                      AS ProductName,
    SUM(sli.qty)                                     AS NetQty,
    SUM(sli.qty * (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END)) AS NetValue,
    COUNT(DISTINCT sl.sale_id)                       AS Bills
FROM tblSales sl WITH (NOLOCK)
INNER JOIN tblSalesLineItems sli WITH (NOLOCK) ON sli.sale_id = sl.sale_id AND sli.shop_id = sl.shop_id
INNER JOIN tblProductItem pi WITH (NOLOCK) ON sli.Product_Item_ID = pi.Product_Item_ID
INNER JOIN tblDefProducts p WITH (NOLOCK) ON pi.Product_ID = p.product_id
WHERE sl.shop_id = 10
  AND sl.sale_date >= @From
  AND sl.sale_date < DATEADD(DAY, 1, @To)
  AND ISNULL(sl.IsVoided, 0) = 0
GROUP BY p.product_id, p.Product_code, p.item_name
HAVING SUM(sli.qty) > 0
ORDER BY SUM(sli.qty) DESC, SUM(sli.qty * (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END)) DESC, p.Product_code;
