for (const command of document.querySelectorAll(".command")) {
  const button = command.querySelector("button");
  button.addEventListener("click", () => {
    void navigator.clipboard.writeText(command.querySelector("code").textContent).then(() => {
      button.textContent = "Copied";
    });
  });
}
