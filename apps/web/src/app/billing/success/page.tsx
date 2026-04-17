import { redirect } from "next/navigation";

export default function BillingSuccessRedirectPage() {
  redirect("/checkout/success");
}
