-- Movements of one product (@Code) from @From to @To, modelled on Candela report B-11 (Bin Card). Customer comments on sales are left out.
-- Balance is worked backwards from today's stock, so every movement since @From is read and only the asked days are returned.
-- Covers sales, sale returns, transfers in and out, and physical stock audits. Supplier purchases and purchase returns are NOT covered.
WITH items AS (
    SELECT pi.Product_Item_ID
    FROM tblProductItem pi WITH (NOLOCK)
    INNER JOIN tblDefProducts p WITH (NOLOCK) ON pi.Product_ID = p.product_id
    WHERE p.Product_code = @Code
),
stock AS (
    SELECT ISNULL(SUM(inv.quantity), 0) AS CurrentStock
    FROM tblShopProductInventory inv WITH (NOLOCK)
    WHERE inv.shop_id = 10 AND inv.Product_Item_ID IN (SELECT Product_Item_ID FROM items)
),
moves AS (
    SELECT sl.sale_date AS MovedAt,
           CASE WHEN sli.qty < 0 THEN 'Sales Return' ELSE 'Sales' END AS MoveType,
           CAST('' AS nvarchar(200)) AS Branch,
           CAST(sl.invoice_no AS nvarchar(40)) AS RefNo,
           CAST('' AS nvarchar(400)) AS Comments,
           SUM(-sli.qty) AS Change
    FROM tblSalesLineItems sli WITH (NOLOCK)
    INNER JOIN tblSales sl WITH (NOLOCK) ON sli.sale_id = sl.sale_id AND sli.shop_id = sl.shop_id
    WHERE sli.shop_id = 10 AND sli.Product_Item_ID IN (SELECT Product_Item_ID FROM items)
      AND sl.sale_date >= @From AND ISNULL(sl.IsVoided, 0) = 0
    GROUP BY sl.sale_date, sl.invoice_no, CASE WHEN sli.qty < 0 THEN 'Sales Return' ELSE 'Sales' END
    UNION ALL
    SELECT s.receive_date, 'STR-IN', CAST(sh.shop_name AS nvarchar(200)), CAST(s.str_number AS nvarchar(40)),
           CAST(s.comments AS nvarchar(400)), SUM(si.receive_quantity)
    FROM tblStrItems si WITH (NOLOCK)
    INNER JOIN tblStrs s WITH (NOLOCK) ON si.str_id = s.str_id
    LEFT JOIN tblDefShops sh WITH (NOLOCK) ON s.dispatch_shop_id = sh.shop_id
    WHERE si.Receive_Shop_ID = 10 AND si.Product_Item_ID IN (SELECT Product_Item_ID FROM items)
      AND s.receive_status = 'Received' AND si.receive_quantity > 0 AND s.receive_date >= @From
    GROUP BY s.receive_date, sh.shop_name, s.str_number, s.comments
    UNION ALL
    SELECT s.dispatch_date, 'STR-Out', CAST(sh.shop_name AS nvarchar(200)), CAST(s.str_number AS nvarchar(40)),
           CAST(s.comments AS nvarchar(400)), -SUM(si.dispatch_quantity)
    FROM tblStrItems si WITH (NOLOCK)
    INNER JOIN tblStrs s WITH (NOLOCK) ON si.str_id = s.str_id
    LEFT JOIN tblDefShops sh WITH (NOLOCK) ON s.receive_shop_id = sh.shop_id
    WHERE si.Dispatch_Shop_ID = 10 AND si.Product_Item_ID IN (SELECT Product_Item_ID FROM items)
      AND si.dispatch_quantity > 0 AND s.dispatch_date >= @From
    GROUP BY s.dispatch_date, sh.shop_name, s.str_number, s.comments
    UNION ALL
    SELECT c.check_date,
           CASE WHEN SUM(ci.Physical_Quantity - ci.System_Quantity) < 0 THEN 'Physical Wastage' ELSE 'Physical Excess' END,
           CAST('' AS nvarchar(200)), CAST(c.pcheck_id AS nvarchar(40)), CAST(c.status AS nvarchar(400)),
           SUM(ci.Physical_Quantity - ci.System_Quantity)
    FROM tblPhysicalInventoryItems ci WITH (NOLOCK)
    INNER JOIN tblPhysicalInventoryChecks c WITH (NOLOCK) ON ci.pcheck_id = c.pcheck_id AND ci.shop_id = c.shop_id
    WHERE ci.shop_id = 10 AND ci.Product_Item_ID IN (SELECT Product_Item_ID FROM items) AND c.check_date >= @From
    GROUP BY c.check_date, c.pcheck_id, c.status
    HAVING SUM(ci.Physical_Quantity - ci.System_Quantity) <> 0
),
running AS (
    SELECT m.*, st.CurrentStock,
           st.CurrentStock - ISNULL(SUM(m.Change) OVER (ORDER BY m.MovedAt DESC, m.MoveType DESC, m.RefNo DESC
                                                        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS Balance
    FROM moves m CROSS JOIN stock st
)
SELECT CONVERT(varchar(16), r.MovedAt, 120) AS MovedAt, r.MoveType, r.Branch, r.RefNo, r.Comments, r.Change, r.Balance, r.CurrentStock
FROM running r
WHERE r.MovedAt < DATEADD(DAY, 1, @To)
ORDER BY r.MovedAt, r.MoveType, r.RefNo;
