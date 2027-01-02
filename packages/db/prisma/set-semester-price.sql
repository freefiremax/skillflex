-- Mirrors STANDARD_SEAT_PRICE for inserts that omit the price. Preserve all
-- existing amounts, unknown prices, statuses and contract dates.
ALTER TABLE public.subscriptions ALTER COLUMN "pricePerSeat" SET DEFAULT 400000;
