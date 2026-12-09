-- Cash, card and credit sales per day. Same rules as the hourly payment summary (shop 10, voided receipts left out).
-- @From and @To are bound by the runner (both days included).
SELECT
    CONVERT(varchar(10), sl.sale_date, 120)          AS SaleDay,
    COUNT(*)                                         AS Receipts,
    SUM(sl.Cash_amt)                                 AS CashSale,
    SUM(sl.Card_amt)                                 AS CardSale,
    SUM(sl.CreditAmount)                             AS CreditSale,
    SUM(sl.Cash_amt + sl.Card_amt + sl.CreditAmount) AS TotalSale
FROM tblSales sl WITH (NOLOCK)
WHERE sl.shop_id = 10
  AND sl.sale_date >= @From
  AND sl.sale_date < DATEADD(DAY, 1, @To)
  AND ISNULL(sl.IsVoided, 0) = 0
GROUP BY CONVERT(varchar(10), sl.sale_date, 120)
ORDER BY SaleDay;
