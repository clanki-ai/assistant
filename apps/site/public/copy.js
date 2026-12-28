const button = document.querySelector(".command button");
const command = document.querySelector(".command code").textContent;

button.addEventListener("click", () => {
  void navigator.clipboard.writeText(command).then(() => {
    button.textContent = "Copied";
  });
});
