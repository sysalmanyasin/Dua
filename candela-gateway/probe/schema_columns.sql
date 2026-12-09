-- Table and column NAMES of the Candela database. Metadata only: it reads no rows from any business table.
SELECT
    c.TABLE_SCHEMA              AS TableSchema,
    c.TABLE_NAME                AS TableName,
    c.COLUMN_NAME               AS ColumnName,
    c.ORDINAL_POSITION          AS Position,
    c.DATA_TYPE                 AS DataType,
    c.CHARACTER_MAXIMUM_LENGTH  AS MaxLength,
    c.IS_NULLABLE               AS IsNullable
FROM INFORMATION_SCHEMA.COLUMNS c
ORDER BY c.TABLE_SCHEMA, c.TABLE_NAME, c.ORDINAL_POSITION;
