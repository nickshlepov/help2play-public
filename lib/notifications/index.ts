import { brevoEmailProvider } from "@/lib/providers/brevo";

export type EmailMessage = {
  to: {
    email: string;
    name?: string;
  };
  subject: string;
  htmlContent: string;
  textContent?: string;
};

export interface EmailProvider {
  send(message: EmailMessage): Promise<void>;
}

export async function sendEmail(message: EmailMessage): Promise<void> {
  await brevoEmailProvider.send(message);
}