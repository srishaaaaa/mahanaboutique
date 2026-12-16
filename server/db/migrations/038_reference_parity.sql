-- Split refunds on returns: how much went back as cash, QR / PayNow and card.
ALTER TABLE pos_returns DROP CONSTRAINT IF EXISTS pos_returns_refund_mode_check;
ALTER TABLE pos_returns ADD CONSTRAINT pos_returns_refund_mode_check CHECK (refund_mode IN ('cash','upi','card','split'));
ALTER TABLE pos_returns ADD COLUMN IF NOT EXISTS refund_cash INT NOT NULL DEFAULT 0;
ALTER TABLE pos_returns ADD COLUMN IF NOT EXISTS refund_upi  INT NOT NULL DEFAULT 0;
ALTER TABLE pos_returns ADD COLUMN IF NOT EXISTS refund_card INT NOT NULL DEFAULT 0;
UPDATE pos_returns SET refund_cash = total WHERE refund_mode = 'cash' AND refund_cash + refund_upi + refund_card = 0;
UPDATE pos_returns SET refund_upi  = total WHERE refund_mode = 'upi'  AND refund_cash + refund_upi + refund_card = 0;
UPDATE pos_returns SET refund_card = total WHERE refund_mode = 'card' AND refund_cash + refund_upi + refund_card = 0;

-- A short code for each category (e.g. SAR). Typing it in a product search lists the whole category.
ALTER TABLE categories ADD COLUMN IF NOT EXISTS code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS categories_code_key ON categories (upper(code)) WHERE code IS NOT NULL;

-- Bills and advance orders whose prices already include GST, and the coupon used when an advance order was booked.
ALTER TABLE pos_advances ADD COLUMN IF NOT EXISTS gst_inclusive BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE pos_advances ADD COLUMN IF NOT EXISTS coupon_code TEXT;
ALTER TABLE pos_sales ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT false;

-- A customer can review a piece from their paid order even after the product was deleted from the shop.
ALTER TABLE product_reviews ALTER COLUMN product_id DROP NOT NULL;
ALTER TABLE product_reviews ADD COLUMN IF NOT EXISTS order_item_id INT REFERENCES order_items(id) ON DELETE SET NULL;
ALTER TABLE product_reviews ADD COLUMN IF NOT EXISTS product_name TEXT;
ALTER TABLE product_reviews ADD COLUMN IF NOT EXISTS product_image TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS product_reviews_item_uniq ON product_reviews (order_item_id, user_id) WHERE order_item_id IS NOT NULL;

-- One-time copy: birthdays saved in My Profile go to the shop's customer list (Date of Birth page). Nothing the shop already holds is changed.
INSERT INTO pos_customers (name, phone, dob)
SELECT DISTINCT ON (phone) name, phone, birthday FROM (
  SELECT COALESCE(p.full_name, '') AS name, p.birthday, p.id,
    right(regexp_replace(COALESCE(NULLIF(p.phone, ''), (SELECT o.shipping_address_snapshot ->> 'phone' FROM orders o WHERE o.user_id = p.id ORDER BY o.id DESC LIMIT 1), ''), '\D', '', 'g'), 10) AS phone
  FROM profiles p WHERE p.birthday IS NOT NULL AND p.role = 'customer') x
WHERE length(phone) >= 7
ORDER BY phone, id DESC
ON CONFLICT (phone) DO UPDATE SET dob = EXCLUDED.dob, name = COALESCE(NULLIF(pos_customers.name, ''), EXCLUDED.name), updated_at = now()
  WHERE pos_customers.dob IS NULL;
