-- Run this in the Supabase SQL Editor to sync auth.users with Prisma User table

create or replace function public.handle_new_user() 
returns trigger as $$
begin
  insert into "public"."User" (id, email, name, role)
  values (
    new.id::text, 
    new.email, 
    coalesce(new.raw_user_meta_data->>'full_name', coalesce(new.raw_user_meta_data->>'name', '')),
    'USER'  -- Adjust role enum if necessary based on Prisma schema
  );
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();