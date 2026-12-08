DECLARE @Start DATETIME = CAST(CAST(GETDATE() AS DATE) AS DATETIME) - 3;
DECLARE @End   DATETIME = GETDATE();
SELECT
    CAST(sl.sale_date AS DATE)  AS SaleDay,
    sl.Cust_name                AS CustomerName,
    SUM(sl.CreditAmount)        AS CreditAmount,
    COUNT(*)                    AS ReceiptCount
FROM tblSales sl WITH (NOLOCK)
WHERE sl.shop_id = 10
  AND sl.sale_date >= @Start
  AND sl.sale_date <= @End
  AND ISNULL(sl.IsVoided, 0) = 0
  AND sl.isCreditSale = 1
GROUP BY CAST(sl.sale_date AS DATE), sl.Cust_name
ORDER BY SaleDay, CreditAmount DESC;
