/**
 * String-literal unions over `enum`, by default.
 */

// A native TS enum compiles to a runtime object, and a numeric enum accepts
// any `number`: a value from JSON or an API gets in unchecked.
export enum ColorEnum {
  Red,
  Green,
  Blue,
}
export function paintBad(color: ColorEnum): ColorEnum {
  return color;
}
const fromApi: number = 99;
paintBad(fromApi); // compiles: any number is assignable to a numeric enum
// @ts-expect-error since TypeScript 5.0, an out-of-range *literal* is caught
paintBad(99);

// A string-literal union has no runtime footprint, and only the exact
// listed values are assignable.
export type Color = "red" | "green" | "blue";
export function paint(color: Color): Color {
  return color;
}
// @ts-expect-error wrong case: not a valid Color
paint("Red");
// @ts-expect-error not a valid Color
paint("puce");
