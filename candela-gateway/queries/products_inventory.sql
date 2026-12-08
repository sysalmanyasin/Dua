DECLARE @EndBoundary DATETIME = CAST(CAST(GETDATE() AS DATE) AS DATETIME); -- today 00:00:00 = exclusive upper bound for 30/60/90 windows (through yesterday 23:59:59.997)
DECLARE @Now DATETIME = GETDATE(); -- live cutoff for Today columns

SELECT p.Product_code AS code, p.item_name AS name, CAST(inv.quantity AS INT) AS stock,
ISNULL(sp.Price, gp.product_price) AS unitPrice, pk.field_name AS generic,
g.field_name AS company, sup.field_name AS supplier, p.Pur_Con_factor AS conversionFactor,
p.Creation_Date AS CreationDate,
str.LastReceiveDate,
sale.LastSaleDate,
sale.NetQty30Days,
sale.NetQty60Days,
sale.NetQty90Days,
sale.SaleValueInclTax30Days,
sale.SaleValueInclTax60Days,
sale.SaleValueInclTax90Days,
sale.SaleValueExclTax30Days,
sale.SaleValueExclTax60Days,
sale.SaleValueExclTax90Days,
sale.NetQtyToday,
sale.SaleValueInclTaxToday,
sale.SaleValueExclTaxToday,
ISNULL(taxinfo.TaxPercent, 0) AS TaxPercent,
CASE WHEN ISNULL(taxinfo.TaxPercent, 0) > 0 THEN 1 ELSE 0 END AS IsTaxable
FROM tblShopProductInventory inv WITH (NOLOCK)
INNER JOIN tblProductItem pi WITH (NOLOCK) ON inv.Product_Item_ID = pi.Product_Item_ID
INNER JOIN tblDefProducts p WITH (NOLOCK) ON pi.Product_ID = p.product_id
LEFT JOIN tblDefPackagingCodes pk WITH (NOLOCK) ON p.Packaging_code_id = pk.packaging_code_id
LEFT JOIN tblDefSuppliers sup WITH (NOLOCK) ON p.supplier_id = sup.supplier_id
LEFT JOIN cboProductGender g WITH (NOLOCK) ON p.Gender = g.Product_Gender_ID
LEFT JOIN tblDefProductPriceShopBased sp WITH (NOLOCK) ON pi.Product_Item_ID = sp.Item_id AND inv.shop_id = sp.Shop_id
LEFT JOIN tblDefProductPrice gp WITH (NOLOCK) ON pi.Product_Item_ID = gp.product_item_id AND (gp.end_date IS NULL OR gp.end_date > GETDATE())
OUTER APPLY (
    SELECT MAX(s.receive_date) AS LastReceiveDate
    FROM tblStrItems si WITH (NOLOCK)
    INNER JOIN tblStrs s WITH (NOLOCK) ON si.str_id = s.str_id
    WHERE si.Product_Item_ID = pi.Product_Item_ID
      AND si.Receive_Shop_ID = inv.shop_id
      AND si.receive_quantity > 0
      AND s.receive_status = 'Received'
) str
OUTER APPLY (
    SELECT
        MAX(sl.sale_date) AS LastSaleDate,
        MAX(CASE WHEN sl.sale_date >= DATEADD(DAY, -90, @EndBoundary) AND sl.sale_date < @EndBoundary THEN 1 ELSE 0 END) AS HasSale90Days,
        SUM(CASE WHEN sl.sale_date >= DATEADD(DAY, -30, @EndBoundary) AND sl.sale_date < @EndBoundary THEN sli.qty ELSE 0 END) AS NetQty30Days,
        SUM(CASE WHEN sl.sale_date >= DATEADD(DAY, -60, @EndBoundary) AND sl.sale_date < @EndBoundary THEN sli.qty ELSE 0 END) AS NetQty60Days,
        SUM(CASE WHEN sl.sale_date >= DATEADD(DAY, -90, @EndBoundary) AND sl.sale_date < @EndBoundary THEN sli.qty ELSE 0 END) AS NetQty90Days,
        SUM(CASE WHEN sl.sale_date >= DATEADD(DAY, -30, @EndBoundary) AND sl.sale_date < @EndBoundary
                 THEN sli.qty * (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END)
                 ELSE 0 END) AS SaleValueInclTax30Days,
        SUM(CASE WHEN sl.sale_date >= DATEADD(DAY, -60, @EndBoundary) AND sl.sale_date < @EndBoundary
                 THEN sli.qty * (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END)
                 ELSE 0 END) AS SaleValueInclTax60Days,
        SUM(CASE WHEN sl.sale_date >= DATEADD(DAY, -90, @EndBoundary) AND sl.sale_date < @EndBoundary
                 THEN sli.qty * (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END)
                 ELSE 0 END) AS SaleValueInclTax90Days,
        SUM(CASE WHEN sl.sale_date >= DATEADD(DAY, -30, @EndBoundary) AND sl.sale_date < @EndBoundary
                 THEN sli.qty * (
                        (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END)
                        - (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN ISNULL(sli.VatChargedPerUnit,0) / sli.PackSize ELSE ISNULL(sli.VatChargedPerUnit,0) END)
                      )
                 ELSE 0 END) AS SaleValueExclTax30Days,
        SUM(CASE WHEN sl.sale_date >= DATEADD(DAY, -60, @EndBoundary) AND sl.sale_date < @EndBoundary
                 THEN sli.qty * (
                        (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END)
                        - (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN ISNULL(sli.VatChargedPerUnit,0) / sli.PackSize ELSE ISNULL(sli.VatChargedPerUnit,0) END)
                      )
                 ELSE 0 END) AS SaleValueExclTax60Days,
        SUM(CASE WHEN sl.sale_date >= DATEADD(DAY, -90, @EndBoundary) AND sl.sale_date < @EndBoundary
                 THEN sli.qty * (
                        (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END)
                        - (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN ISNULL(sli.VatChargedPerUnit,0) / sli.PackSize ELSE ISNULL(sli.VatChargedPerUnit,0) END)
                      )
                 ELSE 0 END) AS SaleValueExclTax90Days,
        SUM(CASE WHEN sl.sale_date >= @EndBoundary AND sl.sale_date < @Now THEN sli.qty ELSE 0 END) AS NetQtyToday,
        SUM(CASE WHEN sl.sale_date >= @EndBoundary AND sl.sale_date < @Now
                 THEN sli.qty * (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END)
                 ELSE 0 END) AS SaleValueInclTaxToday,
        SUM(CASE WHEN sl.sale_date >= @EndBoundary AND sl.sale_date < @Now
                 THEN sli.qty * (
                        (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize ELSE sli.PriceAfterDiscount END)
                        - (CASE WHEN sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN ISNULL(sli.VatChargedPerUnit,0) / sli.PackSize ELSE ISNULL(sli.VatChargedPerUnit,0) END)
                      )
                 ELSE 0 END) AS SaleValueExclTaxToday
    FROM tblSalesLineItems sli WITH (NOLOCK)
    INNER JOIN tblSales sl WITH (NOLOCK) ON sli.sale_id = sl.sale_id AND sli.shop_id = sl.shop_id
    WHERE sli.Product_Item_ID = pi.Product_Item_ID
      AND sli.shop_id = inv.shop_id
) sale
OUTER APPLY (
    SELECT TOP 1
        CASE WHEN (sli2.PriceAfterDiscount - ISNULL(sli2.VatChargedPerUnit,0)) > 0
             THEN ISNULL(sli2.VatChargedPerUnit,0) * 100.0 / (sli2.PriceAfterDiscount - ISNULL(sli2.VatChargedPerUnit,0))
             ELSE 0 END AS TaxPercent
    FROM tblSalesLineItems sli2 WITH (NOLOCK)
    INNER JOIN tblSales sl2 WITH (NOLOCK) ON sli2.sale_id = sl2.sale_id AND sli2.shop_id = sl2.shop_id
    WHERE sli2.Product_Item_ID = pi.Product_Item_ID AND sli2.shop_id = inv.shop_id
    ORDER BY sl2.sale_date DESC
) taxinfo
WHERE inv.shop_id = 10 AND (inv.quantity <> 0 OR sale.HasSale90Days = 1 OR ISNULL(sale.NetQtyToday, 0) <> 0)
