import React from "react";
import { vi } from "vitest";
import "@testing-library/jest-dom/vitest";

vi.mock("next/image", () => ({
	default: (props: React.ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => {
		const { priority, ...imgProps } = props;
		return React.createElement("img", imgProps);
	},
}));
