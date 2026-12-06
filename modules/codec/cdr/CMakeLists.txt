# Optional standalone ESP-IDF component. Moddable uses manifest.json instead.
idf_component_register(
    SRCS "microcdr-build.c"
    INCLUDE_DIRS "vendor/microcdr/include" "microcdr-config"
)
