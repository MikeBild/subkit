"""Read a single row using the signed Desktop bundle's libpq."""
import ctypes


def query_libpq(path: str, fields: dict[str, str], sql: str, columns: int = 6) -> list[list[str]] | None:
    """Read one row using the signed bundle's libpq. The bundle omits psql."""
    pointer = ctypes.c_void_p
    char = ctypes.c_char_p
    integer = ctypes.c_int
    try:
        lib = ctypes.CDLL(path)
        bindings = {
            "PQconnectdbParams": (pointer, [ctypes.POINTER(char), ctypes.POINTER(char), integer]),
            "PQstatus": (integer, [pointer]),
            "PQfinish": (None, [pointer]),
            "PQexec": (pointer, [pointer, char]),
            "PQresultStatus": (integer, [pointer]),
            "PQntuples": (integer, [pointer]),
            "PQnfields": (integer, [pointer]),
            "PQgetisnull": (integer, [pointer, integer, integer]),
            "PQgetvalue": (char, [pointer, integer, integer]),
            "PQclear": (None, [pointer]),
        }
        for name, (result, arguments) in bindings.items():
            function = getattr(lib, name)
            function.restype = result
            function.argtypes = arguments
        strings = char * (len(fields) + 1)
        keys = strings(*(key.encode() for key in fields), None)
        values = strings(*(value.encode() for value in fields.values()), None)
        connection = lib.PQconnectdbParams(keys, values, 0)
        if not connection:
            return None
        try:
            if lib.PQstatus(connection) != 0:
                return None
            result = lib.PQexec(connection, sql.encode())
            if not result:
                return None
            try:
                if lib.PQresultStatus(result) != 2 or lib.PQntuples(result) != 1 or lib.PQnfields(result) != columns:
                    return None
                if any(lib.PQgetisnull(result, 0, column) for column in range(columns)):
                    return None
                return [[lib.PQgetvalue(result, 0, column).decode() for column in range(columns)]]
            finally:
                lib.PQclear(result)
        finally:
            lib.PQfinish(connection)
    except (OSError, AttributeError, ValueError):
        return None
