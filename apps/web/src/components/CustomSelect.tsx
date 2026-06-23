"use client";

import React, { useEffect, useRef, useState } from "react";

export type DropdownOption = {
  value: string;
  label: string;
  description?: string;
};

type CustomSelectProps = {
  label?: string;
  helperText?: string;
  value: string;
  options: DropdownOption[];
  placeholder?: string;
  onChange: (value: string) => void;
};

function getLogoForValue(value: string) {
  switch (value) {
    case "salesforce":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="#00A1E0" className="select-option-logo" aria-hidden="true">
          <path d="M19.1 11.2c-.3 0-.6.1-.8.2C17.6 9.2 15.5 8 13.1 8c-2.8 0-5.1 1.7-6 4.1-.3-.1-.6-.2-.9-.2-2.1 0-3.8 1.7-3.8 3.8s1.7 3.8 3.8 3.8h12.9c2 0 3.7-1.7 3.7-3.7-.1-2.1-1.7-3.8-3.7-3.8z" />
        </svg>
      );
    case "hubspot":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="#FF7A59" className="select-option-logo" aria-hidden="true">
          <path d="M21.4 11.6c-.6 0-1.1.4-1.3.9l-2.4-.7c0-.2.1-.5.1-.8 0-2.4-2-4.4-4.4-4.4S9 8.6 9 11c0 .6.1 1.1.4 1.6l-1.5 2.1c-.5-.4-1.2-.6-1.9-.6-1.7 0-3 1.3-3 3s1.3 3 3 3 3-1.3 3-3c0-.3 0-.6-.1-.9l1.5-2.1c.5.3 1.1.5 1.7.5 1 0 1.9-.5 2.5-1.2l2.4.7c0 .2-.1.5-.1.8 0 2.4 2 4.4 4.4 4.4s4.4-2 4.4-4.4-2-4.2-4.4-4.2zm-12.4 7c0-.6.4-1 1-1s1 .4 1 1-.4 1-1 1-1-.4-1-1zm4.4-7.6c0-1.3 1.1-2.4 2.4-2.4s2.4 1.1 2.4 2.4-1.1 2.4-2.4 2.4-2.4-1.1-2.4-2.4zm8 3.6c0 1.3-1.1 2.4-2.4 2.4s-2.4-1.1-2.4-2.4 1.1-2.4 2.4-2.4 2.4 1.1 2.4 2.4z"/>
        </svg>
      );
    case "google-sheets":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="select-option-logo" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3" fill="#0F9D58" />
          <path d="M9 3v18M15 3v18M3 9h18M3 15h18" stroke="rgba(255,255,255,0.7)" strokeWidth="1.5" />
        </svg>
      );
    case "csv-excel":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="select-option-logo" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3" fill="#107C41" />
          <path d="M8 8l8 8M16 8l-8 8" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );
    case "google-form":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="select-option-logo" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3" fill="#7248B9" />
          <path d="M8 7h8M8 12h8M8 17h5" stroke="white" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "workday":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#005CB9" strokeWidth="2.5" className="select-option-logo" aria-hidden="true">
          <path d="M12 6a6 6 0 0 0-6 6h2.5a3.5 3.5 0 0 1 7 0H18a6 6 0 0 0-6-6z" fill="#005CB9" fillOpacity="0.1" />
          <circle cx="12" cy="14" r="2" fill="#005CB9" />
        </svg>
      );
    case "greenhouse":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="select-option-logo" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3" fill="#118D57" />
          <path d="M12 7l-5 5h10z" fill="white" />
          <rect x="10" y="12" width="4" height="5" fill="white" />
        </svg>
      );
    case "crm":
    case "webhook":
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="select-option-logo" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244" />
        </svg>
      );
    default:
      return null;
  }
}

export function CustomSelect({
  label,
  helperText,
  value,
  options,
  placeholder,
  onChange,
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [upwards, setUpwards] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  useEffect(() => {
    if (open && rootRef.current) {
      const rect = rootRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      if (spaceBelow < 280 && spaceAbove > 280) {
        setUpwards(true);
      } else {
        setUpwards(false);
      }
    }
  }, [open]);

  const selected = options.find((opt) => opt.value === value);

  return (
    <div className="custom-select-container" ref={rootRef}>
      {label && (
        <div className="custom-select-label-row">
          <span className="custom-select-label">{label}</span>
          {helperText && <span className="custom-select-help">{helperText}</span>}
        </div>
      )}

      <button
        type="button"
        className={`custom-select-trigger ${open ? (upwards ? "open-upwards" : "open") : ""}`}
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="listbox"
      >
        <span className="custom-select-trigger-content">
          <span className="custom-select-trigger-text">{selected?.label || placeholder || "Select option"}</span>
          {selected && getLogoForValue(selected.value)}
        </span>
        <span className="custom-select-caret" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </button>

      {open && (
        <div className={`custom-select-menu ${upwards ? "upwards" : ""}`} role="listbox">
          {options.map((option) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                className={`custom-select-option ${isSelected ? "selected" : ""}`}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                role="option"
                aria-selected={isSelected}
              >
                <div className="custom-select-option-info">
                  <span className="custom-select-option-title">{option.label}</span>
                  {option.description && (
                    <span className="custom-select-option-description">{option.description}</span>
                  )}
                </div>
                {getLogoForValue(option.value)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
