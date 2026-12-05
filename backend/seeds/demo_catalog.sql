-- CraftBridge local catalog snapshot: 33 products, 3 shops, 6 categories.
-- Run demo_accounts.sql first. Local migrated test/dev/demo database ONLY.
-- Source IDs are mapping keys, never inserted as primary keys.
-- Existing products, stock, orders, shops, categories and shipping rules are not overwritten.
-- No orders, addresses, session records or payments are imported.
BEGIN;
DO $seed$
DECLARE
    payload jsonb := $catalog${
  "shops": [
    {
      "id": 1,
      "name": "Kanishka Crafts Studio",
      "slug": "kanishka-crafts-1",
      "status": "active",
      "description": "Handmade crafts from Sri Lanka",
      "owner_email": "seller-demo@example.test",
      "country_code": "LK",
      "banner_image_url": "/media/catalog/b6631015d7bf22bf74a274d7f5559d13.png",
      "profile_image_url": "/media/catalog/fb47f740ae73349a5853004034f07dc7.png"
    },
    {
      "id": 2,
      "name": "Kanishka Buyer Test Shop",
      "slug": "kanishka-buyer-test-shop-3",
      "status": "active",
      "description": "",
      "owner_email": "kanishka.buyer01@example.test",
      "country_code": "LK",
      "banner_image_url": null,
      "profile_image_url": null
    },
    {
      "id": 3,
      "name": "Seller Role Check 02",
      "slug": "seller-role-check-02-4",
      "status": "active",
      "description": "",
      "owner_email": "kanishka.sellercheck02@example.test",
      "country_code": "LK",
      "banner_image_url": null,
      "profile_image_url": null
    }
  ],
  "products": [
    {
      "id": 1,
      "title": "Handmade Clay Mug",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 6,
      "description": "Handmade pottery mug from Sri Lanka",
      "price_cents": 1250
    },
    {
      "id": 2,
      "title": "M02 Visibility Test Bowl",
      "status": "archived",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 6,
      "description": "Local product visibility test",
      "price_cents": 1500
    },
    {
      "id": 3,
      "title": "Handmade Clay Bowl",
      "status": "published",
      "shop_id": 3,
      "currency": "USD",
      "category_id": 6,
      "description": "Handmade clay bowl with a glazed finish.",
      "price_cents": 1250
    },
    {
      "id": 4,
      "title": "Hammered Silver Pendant",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 1,
      "description": "Hand-finished silver pendant with a textured surface and delicate chain.",
      "price_cents": 3200
    },
    {
      "id": 5,
      "title": "Freshwater Pearl Earrings",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 1,
      "description": "Simple freshwater pearl drop earrings with handcrafted metal hooks.",
      "price_cents": 2800
    },
    {
      "id": 6,
      "title": "Braided Copper Cuff",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 1,
      "description": "Adjustable hand-braided copper cuff with a polished finish.",
      "price_cents": 1800
    },
    {
      "id": 7,
      "title": "Natural Stone Bead Bracelet",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 1,
      "description": "Hand-strung natural stone beads on a durable adjustable cord.",
      "price_cents": 1600
    },
    {
      "id": 8,
      "title": "Pressed Flower Resin Necklace",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 1,
      "description": "Hand-poured resin pendant featuring preserved dried flowers.",
      "price_cents": 2400
    },
    {
      "id": 9,
      "title": "Handwoven Rattan Basket",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 2,
      "description": "Natural rattan storage basket woven by hand for shelves and living spaces.",
      "price_cents": 3600
    },
    {
      "id": 10,
      "title": "Macrame Wall Hanging",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 2,
      "description": "Knotted cotton wall hanging with a natural wooden dowel.",
      "price_cents": 4200
    },
    {
      "id": 11,
      "title": "Carved Wooden Candle Holder",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 2,
      "description": "Hand-carved wooden candle holder with a smooth natural finish.",
      "price_cents": 2200
    },
    {
      "id": 12,
      "title": "Coconut Shell Decorative Bowl",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 2,
      "description": "Polished coconut shell bowl for displaying small decorative objects.",
      "price_cents": 1400
    },
    {
      "id": 13,
      "title": "Woven Seagrass Table Runner",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 2,
      "description": "Textured handwoven seagrass runner for a natural dining table setting.",
      "price_cents": 2900
    },
    {
      "id": 14,
      "title": "Handloom Cotton Scarf",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 3,
      "description": "Lightweight handwoven cotton scarf with subtle stripes and fringed edges.",
      "price_cents": 2600
    },
    {
      "id": 15,
      "title": "Batik Cushion Cover",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 3,
      "description": "Hand-dyed batik cotton cushion cover with an abstract floral pattern.",
      "price_cents": 2100
    },
    {
      "id": 16,
      "title": "Linen Table Napkin Set",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 3,
      "description": "Set of four hand-finished linen napkins in warm neutral tones.",
      "price_cents": 3200
    },
    {
      "id": 17,
      "title": "Embroidered Tote Bag",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 3,
      "description": "Reusable cotton tote with hand-embroidered botanical details.",
      "price_cents": 2500
    },
    {
      "id": 18,
      "title": "Woven Cotton Throw Blanket",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 3,
      "description": "Soft handloom cotton throw with a textured weave and tassel edges.",
      "price_cents": 5800
    },
    {
      "id": 19,
      "title": "Botanical Watercolor Painting",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 4,
      "description": "Original hand-painted botanical watercolor on archival paper, unframed.",
      "price_cents": 4500
    },
    {
      "id": 20,
      "title": "Abstract Acrylic Canvas",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 4,
      "description": "Original small acrylic canvas with layered earthy colors.",
      "price_cents": 6500
    },
    {
      "id": 21,
      "title": "Hand-carved Wooden Wall Panel",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 4,
      "description": "Decorative wooden panel with a hand-carved geometric pattern.",
      "price_cents": 5500
    },
    {
      "id": 22,
      "title": "Hand-printed Linocut Landscape",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 4,
      "description": "Hand-printed landscape linocut on thick fine-art paper, unframed.",
      "price_cents": 3000
    },
    {
      "id": 23,
      "title": "Coastal Ink Illustration",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 4,
      "description": "Original ink illustration of a quiet coastal village on textured paper.",
      "price_cents": 3800
    },
    {
      "id": 24,
      "title": "Hand-poured Soy Candle",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 5,
      "description": "Small hand-poured soy wax candle in a reusable glass jar.",
      "price_cents": 1800
    },
    {
      "id": 25,
      "title": "Handmade Paper Journal",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 5,
      "description": "Hand-bound journal with textured handmade paper and a fabric cover.",
      "price_cents": 2200
    },
    {
      "id": 26,
      "title": "Botanical Greeting Card Set",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 5,
      "description": "Set of five handmade greeting cards with botanical illustrations.",
      "price_cents": 1200
    },
    {
      "id": 27,
      "title": "Artisan Wooden Keyring",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 5,
      "description": "Hand-shaped wooden keyring with a polished natural finish.",
      "price_cents": 900
    },
    {
      "id": 28,
      "title": "Handcrafted Keepsake Box",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 5,
      "description": "Small handmade wooden keepsake box with a fitted lid.",
      "price_cents": 3400
    },
    {
      "id": 29,
      "title": "Glazed Ceramic Coffee Mug",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 6,
      "description": "Hand-thrown ceramic mug with a glossy earthy glaze and curved handle.",
      "price_cents": 2400
    },
    {
      "id": 30,
      "title": "Speckled Stoneware Bowl",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 6,
      "description": "Hand-thrown stoneware bowl with a speckled glaze.",
      "price_cents": 2800
    },
    {
      "id": 31,
      "title": "Terracotta Planter",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 6,
      "description": "Handcrafted terracotta planter with drainage hole for small plants.",
      "price_cents": 2600
    },
    {
      "id": 32,
      "title": "Hand-painted Ceramic Plate",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 6,
      "description": "Decorative ceramic plate with a hand-painted botanical motif.",
      "price_cents": 3500
    },
    {
      "id": 33,
      "title": "Small Ceramic Bud Vase",
      "status": "published",
      "shop_id": 1,
      "currency": "USD",
      "category_id": 6,
      "description": "Hand-shaped ceramic vase with a narrow neck and soft matte glaze.",
      "price_cents": 2300
    }
  ],
  "inventory": [
    {
      "product_id": 1,
      "available_qty": 7
    },
    {
      "product_id": 2,
      "available_qty": 2
    },
    {
      "product_id": 3,
      "available_qty": 7
    },
    {
      "product_id": 4,
      "available_qty": 12
    },
    {
      "product_id": 5,
      "available_qty": 15
    },
    {
      "product_id": 6,
      "available_qty": 20
    },
    {
      "product_id": 7,
      "available_qty": 25
    },
    {
      "product_id": 8,
      "available_qty": 18
    },
    {
      "product_id": 9,
      "available_qty": 14
    },
    {
      "product_id": 10,
      "available_qty": 10
    },
    {
      "product_id": 11,
      "available_qty": 16
    },
    {
      "product_id": 12,
      "available_qty": 24
    },
    {
      "product_id": 13,
      "available_qty": 12
    },
    {
      "product_id": 14,
      "available_qty": 18
    },
    {
      "product_id": 15,
      "available_qty": 20
    },
    {
      "product_id": 16,
      "available_qty": 14
    },
    {
      "product_id": 17,
      "available_qty": 16
    },
    {
      "product_id": 18,
      "available_qty": 9
    },
    {
      "product_id": 19,
      "available_qty": 5
    },
    {
      "product_id": 20,
      "available_qty": 4
    },
    {
      "product_id": 21,
      "available_qty": 7
    },
    {
      "product_id": 22,
      "available_qty": 12
    },
    {
      "product_id": 23,
      "available_qty": 6
    },
    {
      "product_id": 24,
      "available_qty": 24
    },
    {
      "product_id": 25,
      "available_qty": 18
    },
    {
      "product_id": 26,
      "available_qty": 30
    },
    {
      "product_id": 27,
      "available_qty": 34
    },
    {
      "product_id": 28,
      "available_qty": 12
    },
    {
      "product_id": 29,
      "available_qty": 20
    },
    {
      "product_id": 30,
      "available_qty": 16
    },
    {
      "product_id": 31,
      "available_qty": 15
    },
    {
      "product_id": 32,
      "available_qty": 8
    },
    {
      "product_id": 33,
      "available_qty": 18
    }
  ],
  "categories": [
    {
      "id": 1,
      "name": "Jewelry",
      "slug": "jewelry",
      "is_active": true,
      "description": "Handmade jewelry and accessories"
    },
    {
      "id": 2,
      "name": "Home Decor",
      "slug": "home-decor",
      "is_active": true,
      "description": "Handmade decorations for homes"
    },
    {
      "id": 3,
      "name": "Textiles",
      "slug": "textiles",
      "is_active": true,
      "description": "Handwoven and handcrafted fabrics"
    },
    {
      "id": 4,
      "name": "Art",
      "slug": "art",
      "is_active": true,
      "description": "Original handmade artwork"
    },
    {
      "id": 5,
      "name": "Gifts",
      "slug": "gifts",
      "is_active": true,
      "description": "Unique handmade gift items"
    },
    {
      "id": 6,
      "name": "Pottery",
      "slug": "pottery",
      "is_active": true,
      "description": "Handcrafted ceramic products"
    }
  ],
  "product_images": [
    {
      "alt_text": "",
      "image_url": "/media/catalog/a44d7df66380aa04c885a5f45db2023e.png",
      "product_id": 1,
      "sort_order": 0
    },
    {
      "alt_text": "",
      "image_url": "/media/catalog/fca565b6b0ad19691be6cd56e6d3ecc3.jpg",
      "product_id": 3,
      "sort_order": 0
    },
    {
      "alt_text": "",
      "image_url": "/media/catalog/29b7efdab3d1dfb96fc0689092854893.jpg",
      "product_id": 4,
      "sort_order": 0
    },
    {
      "alt_text": "Freshwater Pearl Earrings",
      "image_url": "/media/catalog/c0bdd302ac5e511edf9fddd0cea5b6a5.jpg",
      "product_id": 5,
      "sort_order": 0
    },
    {
      "alt_text": "Braided Copper Cuff",
      "image_url": "/media/catalog/14e656909bfe76785f05b7d0face2faa.jpg",
      "product_id": 6,
      "sort_order": 0
    },
    {
      "alt_text": "Natural Stone Bead Bracelet",
      "image_url": "/media/catalog/a948c3ecdfd47dc23bc9258e9df15ffe.jpg",
      "product_id": 7,
      "sort_order": 0
    },
    {
      "alt_text": "Pressed Flower Resin Necklace",
      "image_url": "/media/catalog/5a53e472edb42e965684b4dd513a75bb.jpg",
      "product_id": 8,
      "sort_order": 0
    },
    {
      "alt_text": "Handwoven Rattan Basket",
      "image_url": "/media/catalog/a0c571af2b2260136e4fad564ea09def.jpg",
      "product_id": 9,
      "sort_order": 0
    },
    {
      "alt_text": "Macrame Wall Hanging",
      "image_url": "/media/catalog/c42a1f0e0c7577621430e079bc4892c0.jpg",
      "product_id": 10,
      "sort_order": 0
    },
    {
      "alt_text": "Carved Wooden Candle Holder",
      "image_url": "/media/catalog/b88cc84747261b164e9cc28450d1f62e.jpg",
      "product_id": 11,
      "sort_order": 0
    },
    {
      "alt_text": "Coconut Shell Decorative Bowl",
      "image_url": "/media/catalog/0bcc70acb9fcf81f5241b5e1934d3ce5.jpg",
      "product_id": 12,
      "sort_order": 0
    },
    {
      "alt_text": "Woven Seagrass Table Runner",
      "image_url": "/media/catalog/09cd606001959772a106de83b1828c96.jpg",
      "product_id": 13,
      "sort_order": 0
    },
    {
      "alt_text": "Handloom Cotton Scarf",
      "image_url": "/media/catalog/f9e3be09249106e925e21b551772637f.jpg",
      "product_id": 14,
      "sort_order": 0
    },
    {
      "alt_text": "Batik Cushion Cover",
      "image_url": "/media/catalog/bf8919a1ef0c07e04e08df5601928baf.jpg",
      "product_id": 15,
      "sort_order": 0
    },
    {
      "alt_text": "Linen Table Napkin Set",
      "image_url": "/media/catalog/93a4328b4aff96f8941efb65782de5f2.jpg",
      "product_id": 16,
      "sort_order": 0
    },
    {
      "alt_text": "Embroidered Tote Bag",
      "image_url": "/media/catalog/2f643b2c1d3bfb8db76475986ae66990.jpg",
      "product_id": 17,
      "sort_order": 0
    },
    {
      "alt_text": "Woven Cotton Throw Blanket",
      "image_url": "/media/catalog/609a946b021872f1871207c45983e05d.jpg",
      "product_id": 18,
      "sort_order": 0
    },
    {
      "alt_text": "Botanical Watercolor Painting",
      "image_url": "/media/catalog/6dadf1d5eb6e06709b3922474ac4bf4c.jpg",
      "product_id": 19,
      "sort_order": 0
    },
    {
      "alt_text": "Abstract Acrylic Canvas",
      "image_url": "/media/catalog/e1506456b9128842e04ea5b92181b445.jpg",
      "product_id": 20,
      "sort_order": 0
    },
    {
      "alt_text": "Hand-carved Wooden Wall Panel",
      "image_url": "/media/catalog/63a929c54194551c3acdf1120e3969d0.jpg",
      "product_id": 21,
      "sort_order": 0
    },
    {
      "alt_text": "Hand-printed Linocut Landscape",
      "image_url": "/media/catalog/c440493247f321ad9b626ac73d85d349.jpg",
      "product_id": 22,
      "sort_order": 0
    },
    {
      "alt_text": "Coastal Ink Illustration",
      "image_url": "/media/catalog/91bb9f7cd342d00ad2df1c9204b14b9b.jpg",
      "product_id": 23,
      "sort_order": 0
    },
    {
      "alt_text": "Hand-poured Soy Candle",
      "image_url": "/media/catalog/8e895c50b2f92c84f82598fd25a52bfa.jpg",
      "product_id": 24,
      "sort_order": 0
    },
    {
      "alt_text": "Handmade Paper Journal",
      "image_url": "/media/catalog/3a457b68644b427c3d1e74c94ec1867a.jpg",
      "product_id": 25,
      "sort_order": 0
    },
    {
      "alt_text": "Botanical Greeting Card Set",
      "image_url": "/media/catalog/df3e4be7e831290f3d2ecc4f20539a02.jpg",
      "product_id": 26,
      "sort_order": 0
    },
    {
      "alt_text": "Artisan Wooden Keyring",
      "image_url": "/media/catalog/7117ddae9b001e0703bb3169f2223385.jpg",
      "product_id": 27,
      "sort_order": 0
    },
    {
      "alt_text": "Handcrafted Keepsake Box",
      "image_url": "/media/catalog/f77071b87c755457014eb653c40a81ec.jpg",
      "product_id": 28,
      "sort_order": 0
    },
    {
      "alt_text": "Glazed Ceramic Coffee Mug",
      "image_url": "/media/catalog/15c03b8a2d7688910f36f73a0f4573f0.jpg",
      "product_id": 29,
      "sort_order": 0
    },
    {
      "alt_text": "Speckled Stoneware Bowl",
      "image_url": "/media/catalog/078b2df75b0e71e5ecb38ac24323cd73.jpg",
      "product_id": 30,
      "sort_order": 0
    },
    {
      "alt_text": "Terracotta Planter",
      "image_url": "/media/catalog/c4e32218fe0357f335bc21c814e7dd86.jpg",
      "product_id": 31,
      "sort_order": 0
    },
    {
      "alt_text": "Hand-painted Ceramic Plate",
      "image_url": "/media/catalog/2803f26a57f56eefbd7d484b2f8c7aed.jpg",
      "product_id": 32,
      "sort_order": 0
    },
    {
      "alt_text": "Small Ceramic Bud Vase",
      "image_url": "/media/catalog/3d06b36e5218f3115915fe34a7b0233d.jpg",
      "product_id": 33,
      "sort_order": 0
    }
  ],
  "shipping_rates": [
    {
      "shop_id": 1,
      "is_active": true,
      "base_fee_cents": 700,
      "destination_country": "US",
      "additional_item_fee_cents": 100
    }
  ]
}$catalog$::jsonb;
    c jsonb; s jsonb; p jsonb; i jsonb; r jsonb;
    category_map jsonb := '{}'::jsonb;
    shop_map jsonb := '{}'::jsonb;
    product_map jsonb := '{}'::jsonb;
    owner_id bigint; app_id bigint; shop_id_new bigint; category_id_new bigint;
    product_id_new bigint; matched_count bigint; app_status text; existing_slug text;
    shop_owner bigint; existing_app bigint; seller_role smallint;
    tbl text; seq_name regclass; max_id bigint; last_id bigint; called boolean;
    inserted_count int := 0; skipped_count int := 0;
BEGIN
    IF current_database() !~* '(^|[_-])(test|dev|demo|local)([_-]|$)' THEN
        RAISE EXCEPTION 'Use your own local test/dev/demo database only: %', current_database();
    END IF;
    IF current_schema() <> 'public' THEN
        RAISE EXCEPTION 'Expected the public schema. Check search_path.';
    END IF;
    -- Serialize this local import; fail rather than collide with an active writer.
    LOCK TABLE users, user_roles, categories, seller_applications, shops,
        products, product_images, inventory, seller_shipping_rates IN SHARE ROW EXCLUSIVE MODE;
    SELECT id INTO STRICT seller_role FROM roles WHERE name = 'seller';
    -- Handle sequences behind manually inserted IDs without copying old IDs.
    FOREACH tbl IN ARRAY ARRAY['categories','seller_applications','shops','products','product_images','seller_shipping_rates'] LOOP
        seq_name := pg_get_serial_sequence('public.' || tbl, 'id')::regclass;
        EXECUTE format('SELECT max(id) FROM public.%I',tbl) INTO max_id;
        EXECUTE format('SELECT last_value, is_called FROM %s',seq_name) INTO last_id,called;
        IF max_id IS NOT NULL AND (max_id > last_id OR (max_id = last_id AND NOT called)) THEN
            PERFORM setval(seq_name,max_id,true);
        END IF;
    END LOOP;
    FOR c IN SELECT value FROM jsonb_array_elements(payload->'categories') LOOP
        INSERT INTO categories(name,slug,description,is_active)
        VALUES(c->>'name',c->>'slug',c->>'description',(c->>'is_active')::boolean)
        ON CONFLICT(slug) DO NOTHING;
        SELECT id INTO STRICT category_id_new FROM categories WHERE slug=c->>'slug';
        category_map := category_map || jsonb_build_object(c->>'id',category_id_new);
    END LOOP;
    FOR s IN SELECT value FROM jsonb_array_elements(payload->'shops') LOOP
        SELECT id INTO owner_id FROM users WHERE email=s->>'owner_email' AND status='active';
        IF NOT FOUND THEN RAISE EXCEPTION 'Missing active demo owner %. Run demo_accounts.sql first.',s->>'owner_email'; END IF;
        -- Approved demo shop owners need the seller role, including the buyer demo account.
        INSERT INTO user_roles(user_id,role_id) VALUES(owner_id,seller_role) ON CONFLICT DO NOTHING;
        SELECT id,status INTO app_id,app_status FROM seller_applications WHERE user_id=owner_id;
        IF NOT FOUND THEN
            INSERT INTO seller_applications(user_id,store_name,country_code,description,status,reviewed_at)
            VALUES(owner_id,s->>'name',s->>'country_code',s->>'description','approved',now()) RETURNING id INTO app_id;
        ELSIF app_status <> 'approved' THEN
            RAISE EXCEPTION 'Existing application for % is %. Not changing its decision.',s->>'owner_email',app_status;
        END IF;
        SELECT id,slug,application_id INTO shop_id_new,existing_slug,existing_app FROM shops WHERE owner_user_id=owner_id;
        IF FOUND THEN
            IF existing_slug <> s->>'slug' OR existing_app <> app_id THEN
                RAISE EXCEPTION 'Existing shop for % differs from demo shop %. No overwrite.',s->>'owner_email',s->>'slug';
            END IF;
        ELSE
            SELECT owner_user_id INTO shop_owner FROM shops WHERE slug=s->>'slug';
            IF FOUND THEN RAISE EXCEPTION 'Shop slug % already belongs to another owner.',s->>'slug'; END IF;
            INSERT INTO shops(owner_user_id,application_id,name,slug,description,country_code,profile_image_url,banner_image_url,status)
            VALUES(owner_id,app_id,s->>'name',s->>'slug',s->>'description',s->>'country_code',s->>'profile_image_url',s->>'banner_image_url',s->>'status')
            RETURNING id INTO shop_id_new;
        END IF;
        shop_map := shop_map || jsonb_build_object(s->>'id',shop_id_new);
    END LOOP;
    FOR p IN SELECT value FROM jsonb_array_elements(payload->'products') LOOP
        shop_id_new := (shop_map->>(p->>'shop_id'))::bigint;
        category_id_new := (category_map->>(p->>'category_id'))::bigint;
        SELECT count(*),min(id) INTO matched_count,product_id_new FROM products
        WHERE shop_id=shop_id_new AND category_id=category_id_new AND title=p->>'title';
        IF matched_count > 1 THEN RAISE EXCEPTION 'Ambiguous existing product: %',p->>'title'; END IF;
        IF matched_count = 0 THEN
            INSERT INTO products(shop_id,category_id,title,description,price_cents,currency,status)
            VALUES(shop_id_new,category_id_new,p->>'title',p->>'description',(p->>'price_cents')::bigint,p->>'currency',p->>'status')
            RETURNING id INTO product_id_new;
            inserted_count := inserted_count+1;
        ELSE
            skipped_count := skipped_count+1;
        END IF;
        product_map := product_map || jsonb_build_object(p->>'id',product_id_new);
    END LOOP;
    FOR i IN SELECT value FROM jsonb_array_elements(payload->'inventory') LOOP
        product_id_new := (product_map->>(i->>'product_id'))::bigint;
        INSERT INTO inventory(product_id,available_qty,reserved_qty)
        VALUES(product_id_new,(i->>'available_qty')::integer,0) ON CONFLICT(product_id) DO NOTHING;
    END LOOP;
    FOR i IN SELECT value FROM jsonb_array_elements(payload->'product_images') LOOP
        product_id_new := (product_map->>(i->>'product_id'))::bigint;
        IF NOT EXISTS(SELECT 1 FROM product_images WHERE product_id=product_id_new AND image_url=i->>'image_url') THEN
            INSERT INTO product_images(product_id,image_url,alt_text,sort_order)
            VALUES(product_id_new,i->>'image_url',i->>'alt_text',(i->>'sort_order')::integer);
        END IF;
    END LOOP;
    FOR r IN SELECT value FROM jsonb_array_elements(payload->'shipping_rates') LOOP
        shop_id_new := (shop_map->>(r->>'shop_id'))::bigint;
        INSERT INTO seller_shipping_rates(shop_id,destination_country,base_fee_cents,additional_item_fee_cents,is_active)
        VALUES(shop_id_new,r->>'destination_country',(r->>'base_fee_cents')::bigint,(r->>'additional_item_fee_cents')::bigint,(r->>'is_active')::boolean)
        ON CONFLICT(shop_id,destination_country) DO NOTHING;
    END LOOP;
    RAISE NOTICE 'Demo catalog: % inserted, % existing products preserved.',inserted_count,skipped_count;
END $seed$;
COMMIT;
SELECT s.slug, count(p.id) AS total_products,
    count(p.id) FILTER(WHERE p.status='published') AS published_products
FROM shops s LEFT JOIN products p ON p.shop_id=s.id
WHERE s.slug IN ('kanishka-crafts-1','kanishka-buyer-test-shop-3','seller-role-check-02-4')
GROUP BY s.slug ORDER BY s.slug;
