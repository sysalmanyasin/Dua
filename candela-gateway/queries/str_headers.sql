DECLARE @StrStart DATETIME = CAST(CAST(GETDATE() AS DATE) AS DATETIME) - 7;
DECLARE @StrEnd   DATETIME = GETDATE();
SELECT
    s.str_id,
    s.str_number         AS StrNumber,
    s.str_master_id      AS MasterStrId,
    s.Ref_No             AS RefNo,
    s.delivery_media     AS Media,
    s.str_status         AS StrStatus,
    s.issue_date         AS StrDate,
    issueUser.User_name  AS IssuedBy,
    s.dispatch_date      AS DispatchedDate,
    s.dispatch_status    AS DispatchStatus,
    dispatchUser.User_name AS DispatchedBy,
    s.receive_date       AS ReceiveDate,
    s.receive_status     AS ReceiveStatus,
    receiveUser.User_name AS ReceivedBy,
    s.comments           AS Comments,
    s.dispatch_shop_id   AS DispatchShopId,
    dshop.shop_name      AS DispatchBranch,
    s.receive_shop_id    AS ReceiveShopId,
    rshop.shop_name      AS ReceiveBranch,
    CASE WHEN s.dispatch_shop_id = 10 THEN 'out'
         WHEN s.receive_shop_id = 10 THEN 'in'
         ELSE 'other' END AS Direction,
    s.DriverName,
    s.VehicleNumber,
    s.ConsignmentNo,
    s.NoOfBoxes,
    s.WeightofShipment
FROM tblStrs s WITH (NOLOCK)
LEFT JOIN tblDefShops dshop WITH (NOLOCK) ON s.dispatch_shop_id = dshop.shop_id
LEFT JOIN tblDefShops rshop WITH (NOLOCK) ON s.receive_shop_id = rshop.shop_id
LEFT JOIN TblSecurityUser issueUser    WITH (NOLOCK) ON s.issue_user_id    = issueUser.User_id
LEFT JOIN TblSecurityUser dispatchUser WITH (NOLOCK) ON s.dispatch_user_id = dispatchUser.User_id
LEFT JOIN TblSecurityUser receiveUser  WITH (NOLOCK) ON s.receive_user_id  = receiveUser.User_id
WHERE (s.dispatch_shop_id = 10 OR s.receive_shop_id = 10)
  AND s.issue_date >= @StrStart AND s.issue_date <= @StrEnd
ORDER BY s.issue_date DESC, s.str_id;
