"use client";

import { useState } from "react";
import { apiGet } from "@/lib/api";

export interface AddressSearchSelection {
  address: string;
  place_id: string;
  latitude: number;
  longitude: number;
  city: string;
  postal_code: string;
}

interface AddressSearchInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSelect: (place: AddressSearchSelection) => void;
  required?: boolean;
}

export function AddressSearchInput({
  id,
  label,
  value,
  onChange,
  onSelect,
  required = false,
}: AddressSearchInputProps) {
  const [results, setResults] = useState<AddressSearchSelection[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  async function search() {
    if (value.trim().length < 3) {
      setSearchError("Masukkan minimal 3 karakter untuk mencari alamat.");
      return;
    }

    setSearching(true);
    setSearchError(null);
    setResults([]);
    try {
      const matches = await apiGet<unknown[]>(
        `/api/maps/search?q=${encodeURIComponent(value.trim())}`
      );
      const valid = matches.filter((item): item is AddressSearchSelection =>
        Boolean(
          item &&
            typeof item === "object" &&
            "place_id" in item &&
            typeof item.place_id === "string" &&
            "address" in item &&
            typeof item.address === "string" &&
            "latitude" in item &&
            typeof item.latitude === "number" &&
            "longitude" in item &&
            typeof item.longitude === "number" &&
            "city" in item &&
            typeof item.city === "string" &&
            "postal_code" in item &&
            typeof item.postal_code === "string"
        )
      );
      setResults(valid);
      if (valid.length === 0) setSearchError("Alamat tidak ditemukan. Coba kata kunci yang lebih spesifik.");
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Pencarian alamat gagal.");
    } finally {
      setSearching(false);
    }
  }

  return (
    <div>
      <label className="ds-label" htmlFor={id}>{label}</label>
      <div className="flex gap-2">
        <input
          id={id}
          className="ds-input"
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setResults([]);
            setSearchError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void search();
            }
          }}
          autoComplete="off"
          required={required}
        />
        <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm shrink-0" onClick={() => void search()} disabled={searching}>
          {searching ? "Mencari..." : "Cari"}
        </button>
      </div>
      <p className="ds-muted mt-1 text-xs">Cari alamat di OpenStreetMap lalu pilih hasil yang sesuai.</p>
      {searchError ? <p role="alert" className="mt-1 text-xs text-red-700">{searchError}</p> : null}
      {results.length > 0 ? (
        <ul className="mt-2 space-y-2" aria-label="Hasil pencarian alamat">
          {results.map((result) => (
            <li key={result.place_id}>
              <button
                type="button"
                className="w-full rounded-lg border border-slate-200 bg-white p-3 text-left text-sm hover:border-blue-400 hover:bg-blue-50"
                onClick={() => {
                  onSelect(result);
                  setResults([]);
                  setSearchError(null);
                }}
              >
                {result.address}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2 text-xs text-slate-500">
        Data © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
      </p>
    </div>
  );
}
