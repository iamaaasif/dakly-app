'use client';

import type { AreaSearchResult } from '@dakly/contracts/delivery';
import { cn } from '@dakly/ui/cn';
import { Label } from '@dakly/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import { filledClass } from '../new-order-fields';
import { AreaCombobox } from '@/components/area-combobox';
import { useDistricts } from '@/lib/order-entry/search-areas';

type OrderAreaPickerProps = {
  area: AreaSearchResult | null;
  filled: boolean;
  invalid: boolean;
  onChange: (area: AreaSearchResult | null) => void;
};

// City is the whole district. Area narrows it to an upazila, and picking one sets its city too.
export function OrderAreaPicker({ area, filled, invalid, onChange }: OrderAreaPickerProps) {
  const districts = useDistricts();
  const cityId = area ? String(area.districtId) : '';
  return (
    <>
      <div className="space-y-1.5">
        <Label>Area</Label>
        <AreaCombobox
          area={area}
          control={{ 'aria-label': 'Area', 'aria-invalid': invalid && !area }}
          className={cn(filled && filledClass)}
          onChange={onChange}
        />
      </div>
      <div className="space-y-1.5">
        <Label>City</Label>
        <Select
          value={cityId}
          onValueChange={(value) => {
            const district = districts.data?.items.find(({ id }) => String(id) === value);
            if (district)
              onChange({ ...district, districtId: district.id, districtName: district.name });
          }}
        >
          <SelectTrigger
            aria-label="City"
            aria-invalid={invalid && !area}
            className={cn(filled && filledClass)}
          >
            <SelectValue placeholder="Choose a city" />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {districts.data?.items.map(({ id, name }) => (
              <SelectItem key={id} value={String(id)}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </>
  );
}
