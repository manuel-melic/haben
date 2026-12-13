import { useId } from "react";

/**
 * Schalter im Formular, der zwischen Arten mit eigenen Feldern wechselt (Art der Nachricht ans Finanzamt, der Buchung
 * in der manuellen Buchung, der bisherigen Buchhaltung im Umzug): Optionsfelder mit sichtbarem Feldnamen, nebeneinander,
 * am Handy umbrechend (DESIGN.md › Felder, #2112). Chips bleiben den Filtern über Listen. describedBy nennt einen Satz
 * zur gewählten Art.
 */
export function Optionsfelder<T extends string>({
  label,
  options,
  value,
  onChange,
  describedBy,
}: {
  label: string;
  /** `gesperrt`: Grund, warum die Option gerade nicht geht; er steht unter den Optionen (DESIGN.md, Gesperrte Knöpfe) */
  options: readonly { value: T; label: string; gesperrt?: string | undefined }[];
  value: T;
  onChange: (value: T) => void;
  describedBy?: string | undefined;
}) {
  const name = useId();
  const gruende = options.filter((option) => option.gesperrt);
  return (
    <fieldset className="field optionsfelder" aria-describedby={describedBy}>
      <legend>{label}</legend>
      <div className="optionsfelder-reihe">
        {options.map((option) => (
          <label key={option.value} className="checkbox">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              disabled={Boolean(option.gesperrt)}
              aria-describedby={option.gesperrt ? `${name}-${option.value}` : undefined}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
      {gruende.map((option) => (
        <p key={option.value} id={`${name}-${option.value}`} className="field-hint">
          {option.gesperrt}
        </p>
      ))}
    </fieldset>
  );
}
