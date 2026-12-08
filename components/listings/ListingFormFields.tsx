"use client";

import {
  CONDITIONS,
  HANDOVER_OPTIONS,
  ADULT_SIZES,
  YOUTH_SIZES,
} from "@/lib/listings/constants";

type ListingFormValues = {
  brand: string;
  size: string;
  condition: string;
  notes: string;
  handoverMethods: string[];
};

type ListingFormFieldsProps = {
  values: ListingFormValues;
  onChange: (field: keyof ListingFormValues, value: string | string[]) => void;
  showAdultConfirmation: boolean;
  onAdultConfirmationChange: (show: boolean) => void;
  mode: "create" | "edit";
};

export default function ListingFormFields({
  values,
  onChange,
  showAdultConfirmation,
  onAdultConfirmationChange,
  mode,
}: ListingFormFieldsProps) {
  function handleSizeChange(value: string) {
    onChange("size", value);

    onAdultConfirmationChange(
      value.endsWith("M") || value.endsWith("W")
    );
  }

  function toggleHandoverMethod(value: string, checked: boolean) {
    const updatedMethods = checked
      ? [...values.handoverMethods, value]
      : values.handoverMethods.filter((method) => method !== value);

    onChange("handoverMethods", updatedMethods);
  }

  return (
    <>
      <div>
        <label
          className="mb-2 block font-semibold"
          htmlFor={`${mode}-brand`}
        >
          Brand <span className="text-red-600">*</span>
        </label>

        <input
          id={`${mode}-brand`}
          name="brand"
          maxLength={100}
          value={values.brand}
          onChange={(event) => onChange("brand", event.target.value)}
          className="w-full rounded-lg border border-slate-300 p-3"
          placeholder="e.g. Nike"
        />
      </div>

      <div>
        <label
          className="mb-2 block font-semibold"
          htmlFor={`${mode}-size`}
        >
          US cleat size <span className="text-red-600">*</span>
        </label>

        <select
          id={`${mode}-size`}
          name="size"
          required
          value={values.size}
          onChange={(event) => handleSizeChange(event.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white p-3"
        >
          <option value="">Select a size</option>

          <optgroup label="Youth">
            {YOUTH_SIZES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </optgroup>

          <optgroup label="Men's">
            {ADULT_SIZES.map((item) => (
              <option key={item} value={`${item}M`}>
                {item}M
              </option>
            ))}
          </optgroup>

          <optgroup label="Women's">
            {ADULT_SIZES.map((item) => (
              <option key={item} value={`${item}W`}>
                {item}W
              </option>
            ))}
          </optgroup>
        </select>

        {showAdultConfirmation && (
          <div className="mt-4 rounded-lg bg-blue-50 p-4">
            <p className="font-semibold">
              You picked an adult size. Are these cleats for children?
            </p>

            <div className="mt-3 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onAdultConfirmationChange(false)}
                className="rounded-full bg-[#2864c5] px-4 py-2 font-semibold text-white"
              >
                Yes, continue
              </button>

              <button
                type="button"
                onClick={() => {
                  onChange("size", "");
                  onAdultConfirmationChange(false);
                }}
                className="rounded-full border border-blue-200 px-4 py-2 font-semibold"
              >
                Change size
              </button>
            </div>
          </div>
        )}
      </div>

      <div>
        <label
          className="mb-2 block font-semibold"
          htmlFor={`${mode}-condition`}
        >
          Condition <span className="text-red-600">*</span>
        </label>

        <select
          id={`${mode}-condition`}
          name="condition"
          required
          value={values.condition}
          onChange={(event) => onChange("condition", event.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white p-3"
        >
          <option value="">Select condition</option>

          {CONDITIONS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          className="mb-2 block font-semibold"
          htmlFor={`${mode}-notes`}
        >
          Additional details {mode === "create" ? "(optional)" : ""}
        </label>

        <textarea
          id={`${mode}-notes`}
          name="notes"
          maxLength={250}
          rows={4}
          value={values.notes}
          onChange={(event) => onChange("notes", event.target.value)}
          className="w-full rounded-lg border border-slate-300 p-3"
          placeholder="Anything else the next player should know?"
        />

        <p className="mt-1 text-sm text-slate-500">
          Maximum 250 characters.
        </p>
      </div>

      <fieldset>
        <legend className="mb-2 font-semibold">
          Handover method <span className="text-red-600">*</span>
        </legend>

        {HANDOVER_OPTIONS.map(([value, label]) => (
          <label
            key={value}
            className="mt-2 flex items-center gap-2"
          >
            <input
              type="checkbox"
              name="handover_methods"
              value={value}
              checked={values.handoverMethods.includes(value)}
              onChange={(event) =>
                toggleHandoverMethod(value, event.target.checked)
              }
            />

            <span className={value === "weekday_practice" || value === "weekend_practice" ? "font-bold" : "text-slate-700"}>
              {label}
              {(value === "weekday_practice" || value === "weekend_practice") && " (preferred)"}
            </span>
          </label>
        ))}

        <p className="mt-3 text-sm leading-6 text-slate-500">
          Practices are the easiest and safest choice. You will agree on the exact time and place in private messages after you accept a request.
        </p>
      </fieldset>
    </>
  );
}