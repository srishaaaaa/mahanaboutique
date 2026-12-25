-- Existing references renamed into the formats new ones already use (as in the reference shop):
-- website orders read ORD-2026-XXXXX, advance orders DEP-2026-12345.

-- Website orders: year from the order date, five characters derived from the old number.
UPDATE orders
   SET order_number = 'ORD-' || to_char(created_at, 'YYYY') || '-' || upper(substr(md5(id::text || order_number), 1, 5))
 WHERE order_number NOT LIKE 'ORD-%';

-- Website-order bills keep the order number as their payment reference: use the new number there too.
UPDATE pos_sales s SET payment_ref = o.order_number FROM orders o WHERE s.web_order_id = o.id AND s.payment_ref IS DISTINCT FROM o.order_number;

-- Advance orders: DEP-20261214-4367 becomes DEP-2026-<5 digits> (from the row id; id * 48271 mod 100000 never repeats).
-- A number already taken is left as it was. Bills that mention the advance in their notes are renamed too.
CREATE TEMP TABLE adv_code_map AS
  SELECT a.id, a.code AS old_code,
         'DEP-' || substr(a.code, 5, 4) || '-' || lpad(((a.id * 48271) % 100000)::text, 5, '0') AS new_code
  FROM pos_advances a
  WHERE a.code ~ '^DEP-[0-9]{8}-[0-9]{4}$';
DELETE FROM adv_code_map m WHERE EXISTS (SELECT 1 FROM pos_advances x WHERE x.code = m.new_code);
UPDATE pos_sales s SET notes = replace(s.notes, m.old_code, m.new_code) FROM adv_code_map m WHERE s.notes LIKE '%' || m.old_code || '%';
UPDATE pos_advances a SET code = m.new_code FROM adv_code_map m WHERE a.id = m.id;
DROP TABLE adv_code_map;
