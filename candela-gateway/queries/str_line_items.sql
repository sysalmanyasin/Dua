DECLARE @StrStart DATETIME = CAST(CAST(GETDATE() AS DATE) AS DATETIME) - 7;
DECLARE @StrEnd   DATETIME = GETDATE();
SELECT
    si.str_id,
    si.str_item_id,
    p.Product_code   AS ProductCode,
    p.item_name      AS ProductName,
    si.carton_no,
    si.str_quantity,
    si.dispatch_quantity,
    si.receive_quantity,
    si.Net_Dispatch_qty,
    si.product_price,
    si.cost_price
FROM tblStrItems si WITH (NOLOCK)
INNER JOIN tblStrs s WITH (NOLOCK) ON si.str_id = s.str_id
INNER JOIN tblProductItem pi WITH (NOLOCK) ON si.Product_Item_ID = pi.Product_Item_ID
INNER JOIN tblDefProducts p WITH (NOLOCK) ON pi.Product_ID = p.product_id
WHERE (s.dispatch_shop_id = 10 OR s.receive_shop_id = 10)
  AND s.issue_date >= @StrStart AND s.issue_date <= @StrEnd
ORDER BY si.str_id, si.str_item_id;
