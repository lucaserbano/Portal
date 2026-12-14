-- Fixados do perfil real ("hoje"): a Meta não informa quais posts estão fixados, então são marcados à mão
-- lista JSON de refs 'real:<id do Instagram>' (até 3)
ALTER TABLE ig_profiles ADD COLUMN today_pins TEXT NOT NULL DEFAULT '[]';
