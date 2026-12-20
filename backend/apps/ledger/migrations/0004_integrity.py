from django.db import migrations

from common.sql import append_only

BALANCE = """
CREATE OR REPLACE FUNCTION ledger_journal_balanced() RETURNS trigger AS $$
DECLARE d numeric; c numeric; jid uuid;
BEGIN
  jid := COALESCE(NEW.journal_id, OLD.journal_id);
  SELECT COALESCE(SUM(amount) FILTER (WHERE side = 'DEBIT'), 0), COALESCE(SUM(amount) FILTER (WHERE side = 'CREDIT'), 0)
    INTO d, c FROM ledger_entry WHERE journal_id = jid;
  IF d <> c THEN
    RAISE EXCEPTION 'Journal % is unbalanced: debits % credits %', jid, d, c USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS ledger_entry_balanced_trg ON ledger_entry;
CREATE CONSTRAINT TRIGGER ledger_entry_balanced_trg AFTER INSERT ON ledger_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_journal_balanced();

CREATE OR REPLACE FUNCTION ledger_entry_currency() RETURNS trigger AS $$
BEGIN
  IF (SELECT currency FROM ledger_ledgeraccount WHERE id = NEW.account_id) <> (SELECT currency FROM ledger_journal WHERE id = NEW.journal_id) THEN
    RAISE EXCEPTION 'Entry currency differs from its journal' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS ledger_entry_currency_trg ON ledger_entry;
CREATE TRIGGER ledger_entry_currency_trg BEFORE INSERT ON ledger_entry FOR EACH ROW EXECUTE FUNCTION ledger_entry_currency();
"""
UNBALANCE = """
DROP TRIGGER IF EXISTS ledger_entry_balanced_trg ON ledger_entry; DROP FUNCTION IF EXISTS ledger_journal_balanced();
DROP TRIGGER IF EXISTS ledger_entry_currency_trg ON ledger_entry; DROP FUNCTION IF EXISTS ledger_entry_currency();
"""

journal_fw, journal_rv = append_only("ledger_journal")
entry_fw, entry_rv = append_only("ledger_entry")


class Migration(migrations.Migration):
    dependencies = [("ledger", "0003_initial")]
    operations = [
        migrations.RunSQL(BALANCE, UNBALANCE),
        migrations.RunSQL(journal_fw, journal_rv),
        migrations.RunSQL(entry_fw, entry_rv),
    ]
