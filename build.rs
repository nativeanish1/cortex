fn main() {
    println!("cargo:rerun-if-changed=src/player.html");
    println!("cargo:rerun-if-changed=ui");
    println!("cargo:rerun-if-changed=assets");
    #[cfg(windows)]
    winresource::WindowsResource::new()
        .set_icon("assets/cortex.ico")
        .set("ProductName", "Cortex")
        .set("FileDescription", "Cortex")
        .set("CompanyName", "Anish Gupta")
        .compile()
        .expect("Unable to embed the Cortex icon");
}
