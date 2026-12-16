'use client';
import { useState } from 'react';
import { CUSTOMER_ACTIVITY_LABELS, CustomerActivityPermission, type CustomerActivityType, type SiteLifecycleStage, type StageChangeActivityInput } from '@dt/shared';
import { Checkbox, usePermission } from '@/core';

/** Activity that matches ENTERING a stage (lap_dat → the contract was signed first). */
export const ACTIVITY_TYPE_BY_TARGET_STAGE: Record<SiteLifecycleStage, CustomerActivityType> = {
  tu_van: 'ghi_chu', khao_sat: 'khao_sat', bao_gia: 'gui_bao_gia', lap_dat: 'ky_hop_dong', van_hanh: 'ghi_chu', bao_tri: 'ghi_chu',
};
export const activityTypeForStage = (stage: SiteLifecycleStage): CustomerActivityType => ACTIVITY_TYPE_BY_TARGET_STAGE[stage] ?? 'ghi_chu';

/** State for the "Ghi vào nhật ký hoạt động" option. `activity` is undefined when unchecked or without `customers:activity_write` (so it is never sent). */
export function useLogActivity(stage: SiteLifecycleStage | '' | undefined) {
  const allowed = usePermission(CustomerActivityPermission.WRITE);
  const [checked, setChecked] = useState(true);
  const activity: StageChangeActivityInput | undefined = allowed && checked && stage ? { type: activityTypeForStage(stage) } : undefined;
  return { allowed, checked, setChecked, activity };
}

/** Checkbox with the mapped type label; renders nothing without `customers:activity_write`. */
export function LogActivityCheckbox({ id, stage, checked, onChange, allowed = true, label = 'Ghi vào nhật ký hoạt động' }: { id: string; stage: SiteLifecycleStage | '' | undefined; checked: boolean; onChange: (v: boolean) => void; allowed?: boolean; label?: string }) {
  if (!allowed) return null;
  return <Checkbox id={id} label={`${label}${stage ? ` (${CUSTOMER_ACTIVITY_LABELS[activityTypeForStage(stage)]})` : ''}`} checked={checked} onChange={(e) => onChange(e.target.checked)} />;
}

export const recordedToast = (stageLabel: string, logged: boolean) => (logged ? `Đã chuyển sang giai đoạn ${stageLabel} và ghi nhật ký hoạt động` : `Đã chuyển sang giai đoạn ${stageLabel}`);
