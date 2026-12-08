BEGIN;

-- Preserve exchange history when an account is permanently deleted.
-- A NULL participant reference represents a former member. The application
-- layer is responsible for displaying that label and removing personal data.

ALTER TABLE public.cleat_listings
    ALTER COLUMN owner_id DROP NOT NULL;

ALTER TABLE public.cleat_listings
    DROP CONSTRAINT cleat_listings_owner_id_fkey,
    ADD CONSTRAINT cleat_listings_owner_id_fkey
        FOREIGN KEY (owner_id)
        REFERENCES auth.users(id)
        ON DELETE SET NULL;

COMMENT ON COLUMN public.cleat_listings.owner_id IS
    'NULL when the listing owner has permanently deleted their account; display Former member in retained exchange history.';

ALTER TABLE public.cleat_reservations
    ALTER COLUMN requester_id DROP NOT NULL;

ALTER TABLE public.cleat_reservations
    DROP CONSTRAINT cleat_reservations_requester_id_fkey,
    ADD CONSTRAINT cleat_reservations_requester_id_fkey
        FOREIGN KEY (requester_id)
        REFERENCES auth.users(id)
        ON DELETE SET NULL;

COMMENT ON COLUMN public.cleat_reservations.requester_id IS
    'NULL when the requester has permanently deleted their account; display Former member in retained exchange history.';

ALTER TABLE public.cleat_messages
    DROP CONSTRAINT cleat_messages_sender_id_fkey,
    ADD CONSTRAINT cleat_messages_sender_id_fkey
        FOREIGN KEY (sender_id)
        REFERENCES auth.users(id)
        ON DELETE SET NULL;

COMMENT ON COLUMN public.cleat_messages.sender_id IS
    'NULL when the message sender has permanently deleted their account.';

COMMIT;
