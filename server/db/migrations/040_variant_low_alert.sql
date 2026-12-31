-- Each size can have its own low-stock alert level; NULL means it uses the product's level.
ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS low_stock_alert INT CHECK (low_stock_alert IS NULL OR low_stock_alert >= 0);
