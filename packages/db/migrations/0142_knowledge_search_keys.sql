-- Spelling-free keys for knowledge keyword search. A Bangla word and its Banglish spellings
-- ("ডেলিভারি", "delivery", "delivary") all reduce to the same key ("dlbr"): consonants only,
-- with aspirates, v/bh, j/z and c/k/s folded together. Words are separated by a space, one-letter
-- keys are dropped, and Bangla digits become ASCII digits.
CREATE FUNCTION knowledge_search_keys(input text) RETURNS text
  LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE
AS $$
DECLARE
  text_value text := normalize(lower(input), NFC);
BEGIN
  text_value := regexp_replace(text_value, '[ডঢ]়', 'র', 'g');
  text_value := replace(text_value, E'\u09AF\u09BC', '');
  text_value := replace(text_value, E'\u09CD\u09AF', '');
  text_value := translate(text_value, 'কখগঘঙচছজঝযঞটঠডঢণতথদধনপফবভমরলশষসহৎং০১২৩৪৫৬৭৮৯', 'kkggn##jjjnttddntt' || 'ddnpfbbmrlsssht' || 'n0123456789');
  text_value := translate(text_value, 'অআইঈউঊঋএঐওঔািীুূৃেৈোৌ়্ঁঃ', '');
  text_value := regexp_replace(text_value, 'chh|ch', '#', 'g');
  text_value := regexp_replace(text_value, '([kgcjtdpbs])h', '\1', 'g');
  text_value := regexp_replace(text_value, 'ph', 'f', 'g');
  text_value := regexp_replace(text_value, 'd?ge\y', 'j', 'g');
  text_value := regexp_replace(text_value, 'c([eiy])', 's\1', 'g');
  text_value := replace(text_value, 'x', 'ks');
  text_value := translate(text_value, 'cqvz', 'kkbj');
  text_value := translate(text_value, 'aeiouwy', '');
  text_value := regexp_replace(text_value, '[^a-z0-9#]+', ' ', 'g');
  text_value := replace(text_value, '#', 'c');
  text_value := regexp_replace(text_value, '(.)\1+', '\1', 'g');
  text_value := regexp_replace(text_value, '\m[a-z]\M', ' ', 'g');
  RETURN btrim(regexp_replace(text_value, ' +', ' ', 'g'));
END
$$;
--> statement-breakpoint
-- The column is stored: changing knowledge_search_keys later needs the column rebuilt.
ALTER TABLE "knowledge_chunks" ADD COLUMN "search_keys" text GENERATED ALWAYS AS (knowledge_search_keys(content)) STORED;
