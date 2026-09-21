// Canonical location-type options for the add/edit location dropdowns.
// Single source of truth shared by the create flow (MainScreen) and edit flow
// (LocationList) so the two dropdowns can't drift apart.
export interface LocationTypeOption {
  label: string;
  value: string;
}

export const LOCATION_TYPES: LocationTypeOption[] = [
  {label: 'Park / outside', value: 'Park / outside'},
  {label: 'School / daycare', value: 'School / daycare'},
  {label: "Friend / relative's home", value: "Friend / relative's home"},
  {label: 'Museum', value: 'Museum'},
  {label: 'Athletic event / stadium', value: 'Athletic event / stadium'},
  {label: 'Restaurant', value: 'Restaurant'},
  {label: 'Library', value: 'Library'},
  {label: 'Grocery / big box store', value: 'Grocery / big box store'},
  {
    label: 'Office building (e.g., medical or therapy office)',
    value: 'Office building',
  },
  {label: 'In a vehicle (e.g., car, bus)', value: 'In a vehicle'},
  {label: 'Faith-based organization', value: 'Faith-based organization'},
];
