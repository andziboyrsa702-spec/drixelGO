-- Server-only, idempotent PayFast settlement.
create or replace function public.settle_payfast_payment(
  p_payment_id text,
  p_provider_reference text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments%rowtype;
  v_booking public.bookings%rowtype;
begin
  select * into v_payment from public.payments where id=p_payment_id for update;
  if not found then raise exception 'Payment not found'; end if;
  select * into v_booking from public.bookings where id=v_payment.booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_payment.status='paid' and v_booking.payment_status='paid' then return; end if;
  if v_booking.passenger_uid <> v_payment.passenger_uid or v_booking.payment_method='cash'
     or v_booking.fare_zar <> v_payment.amount_zar
     or v_booking.status in ('cancelled','rejected','expired') then
    raise exception 'Payment does not match an eligible booking';
  end if;
  update public.payments set status='paid', provider_reference=p_provider_reference, updated_at=now()
    where id=p_payment_id;
  update public.bookings set payment_status='paid', updated_at=now()
    where id=v_booking.id;
end;
$$;
revoke all on function public.settle_payfast_payment(text,text) from public, anon, authenticated;
grant execute on function public.settle_payfast_payment(text,text) to service_role;
