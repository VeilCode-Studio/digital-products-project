import { CUSTOMER_STATES, type CustomerState } from "@/lib/platform-customers-shared";

export function StatePill({ state }: { state: CustomerState }) {
  return <span className={`customer-pill is-${state}`}>{CUSTOMER_STATES[state]}</span>;
}
