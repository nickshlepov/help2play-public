import type { EmailMessage, EmailProvider } from "../notifications/index";

export const brevoEmailProvider: EmailProvider = {
  async send(message: EmailMessage): Promise<void> {
    const apiKey = process.env.BREVO_API_KEY;

    if (!apiKey) {
      throw new Error("Email provider configuration is missing.");
    }

    const response = await fetch(
      "https://api.brevo.com/v3/smtp/email",
      {
        method: "POST",
        headers: {
          accept: "application/json",
          "api-key": apiKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          sender: {
            name: "Help2Play",
            email: "no-reply@help2play.ca",
          },
          to: [
            {
              email: message.to.email,
              ...(message.to.name
                ? { name: message.to.name }
                : {}),
            },
          ],
          subject: message.subject,
          htmlContent: message.htmlContent,
          ...(message.textContent
            ? { textContent: message.textContent }
            : {}),
        }),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();

      throw new Error(
        `Email delivery failed (${response.status}): ${errorText}`
      );
    }
  },
};