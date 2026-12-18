alter table public.products
  add column showcase_images jsonb,
  add constraint products_showcase_images_check check (
    case
      when showcase_images is null then true
      when kind = 'digital' and jsonb_typeof(showcase_images) = 'array'
        then jsonb_array_length(showcase_images) <= 6
      else false
    end
  );
