-- (Bill number = sale_id, the number Candela prints as "Receipt #".) Biggest bills by value between @From and @To (both days included), shop 10, voided bills left out.
-- @Top is bound by the runner (a whole number, 1 to 100). Bill value is cash + card + credit, the same total as the Sales by date report.
SELECT TOP (@Top)
    sl.sale_id                                       AS InvoiceNo,
    CONVERT(varchar(16), sl.sale_date, 120)          AS SoldAt,
    u.User_name                                      AS UserName,
    ISNULL(sl.Cash_amt, 0)                           AS CashAmt,
    ISNULL(sl.Card_amt, 0)                           AS CardAmt,
    ISNULL(sl.CreditAmount, 0)                       AS CreditAmt,
    ISNULL(sl.Cash_amt, 0) + ISNULL(sl.Card_amt, 0) + ISNULL(sl.CreditAmount, 0) AS TotalValue
FROM tblSales sl WITH (NOLOCK)
LEFT JOIN TblSecurityUser u WITH (NOLOCK) ON sl.user_id = u.User_id
WHERE sl.shop_id = 10
  AND sl.sale_date >= @From
  AND sl.sale_date < DATEADD(DAY, 1, @To)
  AND ISNULL(sl.IsVoided, 0) = 0
ORDER BY ISNULL(sl.Cash_amt, 0) + ISNULL(sl.Card_amt, 0) + ISNULL(sl.CreditAmount, 0) DESC, sl.sale_date, sl.sale_id;
