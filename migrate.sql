-- 旧版本迁移：为已有的 countdowns 表补充 user_id 列
-- 新库直接由 schema.sql 创建，无需执行本文件；部署脚本会容错执行。
ALTER TABLE countdowns ADD COLUMN user_id INTEGER;
