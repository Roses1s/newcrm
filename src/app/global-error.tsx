"use client";

// Последний рубеж: ошибка в корневом layout. Здесь не работают стили темы,
// поэтому оформление — встроенное.
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="ru">
      <body
        style={{
          fontFamily: "system-ui, sans-serif",
          display: "flex",
          minHeight: "100vh",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          margin: 0,
          padding: 24,
        }}
      >
        <div>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>Что-то пошло не так</h1>
          <p style={{ color: "#666", maxWidth: 420 }}>
            CRM временно недоступна. Подождите минуту и обновите страницу.
          </p>
          {error.digest && <p style={{ color: "#999", fontSize: 12 }}>Код ошибки: {error.digest}</p>}
          <button
            onClick={reset}
            style={{ marginTop: 16, padding: "8px 16px", borderRadius: 6, border: "1px solid #ccc", cursor: "pointer" }}
          >
            Повторить
          </button>
        </div>
      </body>
    </html>
  );
}
