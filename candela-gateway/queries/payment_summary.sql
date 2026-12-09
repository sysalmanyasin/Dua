DECLARE @Start DATETIME = CAST(CAST(GETDATE() AS DATE) AS DATETIME) - 3;
DECLARE @End   DATETIME = GETDATE();
SELECT
    CAST(sl.sale_date AS DATE)   AS SaleDay,
    SUM(sl.Cash_amt)             AS CashSale,
    SUM(sl.Card_amt)             AS CardSale,
    SUM(sl.CreditAmount)         AS CreditSale,
    SUM(sl.Cash_amt + sl.Card_amt + sl.CreditAmount) AS TotalSale
FROM tblSales sl WITH (NOLOCK)
WHERE sl.shop_id = 10
  AND sl.sale_date >= @Start
  AND sl.sale_date <= @End
  AND ISNULL(sl.IsVoided, 0) = 0
GROUP BY CAST(sl.sale_date AS DATE)
ORDER BY SaleDay;
